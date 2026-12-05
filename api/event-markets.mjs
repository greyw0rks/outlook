const eventEndpoint="https://outlook-forecast-arena.grandcairn9.chatgpt.site/api/event-markets";

export default {
  async fetch(request){
    if(request.method!=="GET")return new Response("Method not allowed.",{status:405,headers:{Allow:"GET"}});
    const url=new URL(eventEndpoint);
    url.search=new URL(request.url).search;
    try{
      const response=await fetch(url,{signal:AbortSignal.timeout(10000)});
      const headers=new Headers();
      for(const name of ["cache-control","content-type","x-content-type-options"]){
        if(response.headers.has(name))headers.set(name,response.headers.get(name));
      }
      return new Response(response.body,{headers,status:response.status});
    }catch{
      return Response.json({error:"The event feed is temporarily unavailable."},{status:503});
    }
  },
};
