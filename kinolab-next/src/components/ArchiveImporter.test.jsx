import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks=vi.hoisted(()=>({
  invoke:vi.fn(),
  inserted:null,
  existing:null,
  insertError:null,
}));
vi.mock("../services/backend",()=>({
  client:{
    functions:{invoke:(...args)=>mocks.invoke(...args)},
    from:()=>({
      select:()=>({eq:()=>({maybeSingle:async()=>({data:mocks.existing,error:null})})}),
      insert:(payload)=>{
        mocks.inserted=payload;
        return {select:()=>({single:async()=>mocks.insertError
          ?({data:null,error:mocks.insertError})
          :({data:{id:901},error:null})})};
      },
    }),
  },
}));
import ArchiveImporter from "./ArchiveImporter";

const details={
  media_type:"movie",title_en:"Example Film",title_ru:"Пример фильма",title_hy:"Օրինակ ֆիլմ",
  overview_en:"English overview",overview_ru:"Русское описание",overview_hy:"Հայերեն նկարագրություն",
  release_date:"2020-10-15",genres:["Drama"],poster_path:"https://image.tmdb.org/t/p/w500/poster.jpg",
  trailer_url:"https://www.youtube.com/watch?v=abcdefghijk",
};
const rutube={id:"0123456789abcdef0123456789abcdef",title:"Example Film full movie",channel:"Test channel",embed_url:"https://rutube.ru/play/embed/0123456789abcdef0123456789abcdef"};

beforeEach(()=>{
  mocks.invoke.mockReset();mocks.inserted=null;mocks.existing=null;mocks.insertError=null;
  mocks.invoke.mockImplementation(async(_name,{body})=>{
    if(body.action==="archive_search")return {data:{
      tmdbMatches:[{id:123,media_type:"movie",title:"Example Film",release_date:"2020-10-15"}],
      rutubeMatches:[{id:rutube.id,title:rutube.title,channel:rutube.channel}],
    },error:null};
    if(body.action==="details")return {data:{details},error:null};
    if(body.action==="rutube_details")return {data:{rutube},error:null};
    throw new Error("Unexpected action");
  });
});

async function loadArchive() {
  const file=new File([JSON.stringify({films:[{id:1,title:"Example Film"}]})],"db.json",{type:"application/json"});
  Object.defineProperty(file,"text",{value:async()=>JSON.stringify({films:[{id:1,title:"Example Film"}]})});
  fireEvent.change(screen.getByLabelText("Choose db.json"),{target:{files:[file]}});
  await screen.findByText("Example Film");
  await fireEvent.click(screen.getByRole("button",{name:"Search TMDB + Rutube"}));
  await screen.findByText(/TMDB #123/);
}

describe("ArchiveImporter",()=>{
  it("loads db.json, confirms TMDB and Rutube matches, and saves a clean-player unpublished draft",async()=>{
    render(<ArchiveImporter language="en"/>);
    await loadArchive();
    fireEvent.click(screen.getByRole("button",{name:/Example Film Movie/}));
    await screen.findByText(/Пример фильма/);
    fireEvent.click(screen.getByRole("button",{name:/Example Film full movie/}));
    await screen.findByText("Rutube ↗");
    fireEvent.click(screen.getByRole("button",{name:"Add with clean player as draft"}));
    await waitFor(()=>expect(mocks.inserted).not.toBeNull());
    expect(mocks.inserted).toMatchObject({
      title_en:"Example Film",title_ru:"Пример фильма",title_hy:"Օրինակ ֆիլմ",
      overview_en:"English overview",overview_ru:"Русское описание",overview_hy:"Հայերեն նկարագրություն",
      release_date:"2020-10-15",genre_names:["Drama"],poster_path:details.poster_path,
      trailer_url:details.trailer_url,external_watch_url:rutube.embed_url,
      media_type:"movie",episode_links:[],playback_mode:"clean",
      is_published:false,terms_confirmed:false,
    });
    expect(mocks.invoke).toHaveBeenCalledTimes(3);
    expect(await screen.findByText(/Saved as an unpublished draft/)).toBeTruthy();
  });

  it("does not insert a duplicate Rutube URL",async()=>{
    mocks.existing={id:7,title_en:"Already imported"};
    render(<ArchiveImporter language="en"/>);
    await loadArchive();
    fireEvent.click(screen.getByRole("button",{name:/Example Film Movie/}));
    await screen.findByText(/Пример фильма/);
    fireEvent.click(screen.getByRole("button",{name:/Example Film full movie/}));
    await screen.findByText("Rutube ↗");
    fireEvent.click(screen.getByRole("button",{name:"Add with clean player as draft"}));
    await screen.findByText(/This Rutube link already exists/);
    expect(mocks.inserted).toBeNull();
  });
});
