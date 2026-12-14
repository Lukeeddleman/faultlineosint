const {collect}=require("../engine/public.cjs");
module.exports=async(req,res)=>{
 if(req.method!=="GET")return res.status(405).end();
 const result=await collect();
 if(!result.healthy)return res.status(503).json({error:"Sources unavailable"});
 res.setHeader("Cache-Control","public, max-age=30, s-maxage=300, stale-while-revalidate=300");
 res.json(result);
};
