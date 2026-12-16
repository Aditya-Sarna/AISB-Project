const { spawn } = require("child_process");const fs=require("fs");
const dir="/tmp/sovrace";
const p=spawn("node",[require("path").join(__dirname,"..","servers","sovereign-mcp.js")],{env:{...process.env,SOVEREIGN_DIR:dir,SOVEREIGN_FRONT_APP_CMD:"sleep 0.05; echo ChatGPT",SOVEREIGN_POLL_MS:"30"}});
let n=0,got=0;p.stdout.on("data",d=>{got+=String(d).split("\n").filter(Boolean).length;});
const w=(m,pr)=>p.stdin.write(JSON.stringify({jsonrpc:"2.0",id:++n,method:m,params:pr})+"\n");
w("initialize",{});
let i=0;const iv=setInterval(()=>{w("tools/call",{name:"sovereign_log",arguments:{category:"lookup"}});if(++i===100){clearInterval(iv);setTimeout(()=>{const s=JSON.parse(fs.readFileSync(dir+"/state.json"));console.log("events kept:",s.events.length,"/ 100; app seconds:",JSON.stringify(s.appTime));p.stdin.end();},500);}},20);
