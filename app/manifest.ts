import type {MetadataRoute} from "next";

export default function manifest():MetadataRoute.Manifest{
  return {
    name:"FIELD POS",
    short_name:"FIELD",
    description:"FIELD Drink Shop Management System",
    start_url:"/pos",
    scope:"/",
    display:"standalone",
    orientation:"any",
    background_color:"#f6f7f8",
    theme_color:"#f6f7f8",
    lang:"th",
    categories:["business","productivity"],
    icons:[
      {src:"/icon-192.png",sizes:"192x192",type:"image/png",purpose:"any"},
      {src:"/icon-512.png",sizes:"512x512",type:"image/png",purpose:"any"},
      {src:"/icon-maskable-512.png",sizes:"512x512",type:"image/png",purpose:"maskable"}
    ]
  };
}
