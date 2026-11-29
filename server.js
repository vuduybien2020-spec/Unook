const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const QRCode = require("qrcode");
const crypto = require("crypto");

const app = express();
app.set("trust proxy", 1);
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
app.use(express.json({limit:"256kb"}));
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const GIFT_WEBHOOK_TOKEN = process.env.GIFT_WEBHOOK_TOKEN || "";
const rooms = new Map();
const COLORS = ["red","yellow","green","blue"];
const VALUES = ["0","1","2","3","4","5","6","7","8","9","skip","reverse","draw2","wild","wild4"];

function makeDeck() {
  const deck = [];
  for (const color of COLORS) {
    deck.push({id:crypto.randomUUID(),color,value:"0"});
    for (let n=1;n<=9;n++) for(let i=0;i<2;i++) deck.push({id:crypto.randomUUID(),color,value:String(n)});
    for (const value of ["skip","reverse","draw2"]) for(let i=0;i<2;i++) deck.push({id:crypto.randomUUID(),color,value});
  }
  for(let i=0;i<4;i++) deck.push({id:crypto.randomUUID(),color:null,value:"wild"});
  for(let i=0;i<4;i++) deck.push({id:crypto.randomUUID(),color:null,value:"wild4"});
  return shuffle(deck);
}
function shuffle(a){ for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; }
function roomCode(){ return Math.random().toString(36).slice(2,7).toUpperCase(); }
function top(room){ return room.discard[room.discard.length-1]; }
function publicRoom(room, viewerId) {
  return {
    code:room.code, hostId:room.hostId, status:room.status, direction:room.direction,
    currentColor:room.currentColor, currentPlayerId:room.players[room.turn]?.id || null,
    players:room.players.map((p,i)=>({id:p.id,name:p.name,avatar:p.avatar,cardCount:p.hand.length,score:p.score||0,connected:p.connected!==false,host:p.id===room.hostId,turn:i===room.turn,saidUno:p.saidUno})),
    discard:top(room), myHand:room.players.find(p=>p.id===viewerId)?.hand || [],
    queue:room.queue, winner:room.winner, message:room.message, chat:room.chat||[]
  };
}
function emitRoom(room){
  for(const p of room.players) io.to(p.socketId).emit("room:update",publicRoom(room,p.id));
  io.to(room.code).emit("room:public",publicRoom(room,null));
}
function findPlayer(room,id){return room.players.find(p=>p.id===id);}
function drawCards(room, player, count=1){
  for(let i=0;i<count;i++){
    if(!room.deck.length){
      if(room.discard.length<=1) break;
      const keep=room.discard.pop(); room.deck=shuffle(room.discard); room.discard=[keep];
    }
    const card=room.deck.pop(); if(card) player.hand.push(card);
  }
}
function nextIndex(room, steps=1){ return (room.turn + room.direction*steps + room.players.length*10)%room.players.length; }
function canPlay(card, room){
  const t=top(room);
  return card.value==="wild" || card.value==="wild4" || card.color===room.currentColor || card.value===t.value;
}
function startGame(room){
  if(room.players.length!==6) throw new Error("Phòng cần đủ 6 người mới bắt đầu.");
  room.deck=makeDeck(); room.discard=[]; room.direction=1; room.turn=0; room.winner=null;
  for(const p of room.players){p.hand=[];p.saidUno=false;drawCards(room,p,7);}
  let first=room.deck.pop();
  while(first && ["wild","wild4"].includes(first.value)){room.deck.unshift(first);shuffle(room.deck);first=room.deck.pop();}
  room.discard.push(first); room.currentColor=first.color; room.status="playing";
  room.message="Ván mới bắt đầu!"; 
  if(first.value==="skip") room.turn=1;
  if(first.value==="reverse") room.direction=-1;
  if(first.value==="draw2"){drawCards(room,room.players[0],2);room.turn=1;}
}
function finishIfNeeded(room, player){
  if(player.hand.length===0){room.status="finished";room.winner={id:player.id,name:player.name};player.score=(player.score||0)+1;room.message=`${player.name} đã chiến thắng!`;}
}
function playCard(room, player, cardId, chosenColor){
  if(room.status!=="playing") throw new Error("Ván chưa bắt đầu.");
  if(room.players[room.turn]?.id!==player.id) throw new Error("Chưa đến lượt của bạn.");
  const idx=player.hand.findIndex(c=>c.id===cardId); if(idx<0) throw new Error("Không tìm thấy lá bài.");
  const card=player.hand[idx]; if(!canPlay(card,room)) throw new Error("Lá bài không hợp lệ.");
  if(card.value==="wild4" && player.hand.some(c=>c.id!==card.id && c.color===room.currentColor)) throw new Error("Bạn chỉ được đánh +4 khi không có lá cùng màu.");
  if(["wild","wild4"].includes(card.value) && !COLORS.includes(chosenColor)) throw new Error("Hãy chọn màu.");
  player.hand.splice(idx,1); room.discard.push(card);
  room.currentColor=card.color || chosenColor;
  player.saidUno=false;
  if(card.value==="skip") room.turn=nextIndex(room,2);
  else if(card.value==="reverse"){
    room.direction*=-1;
    room.turn=nextIndex(room,1);
  } else if(card.value==="draw2"){
    const target=room.players[nextIndex(room,1)]; drawCards(room,target,2); room.turn=nextIndex(room,2);
  } else if(card.value==="wild4"){
    const target=room.players[nextIndex(room,1)]; drawCards(room,target,4); room.turn=nextIndex(room,2);
  } else room.turn=nextIndex(room,1);
  finishIfNeeded(room,player);
  room.message=`${player.name} đã đánh ${card.value==="wild"?"Đổi màu":card.value==="wild4"?"Đổi màu +4":card.value}.`;
}
io.on("connection", socket=>{
  socket.on("room:create", ({name,avatar}, cb)=>{
    try{
      let code=roomCode(); while(rooms.has(code)) code=roomCode();
      const player={id:crypto.randomUUID(),socketId:socket.id,name:String(name||"Chủ LIVE").slice(0,20),avatar:String(avatar||"🐭"),hand:[],saidUno:false,score:0,connected:true};
      const room={code,hostId:player.id,players:[player],status:"waiting",deck:[],discard:[],turn:0,direction:1,currentColor:null,winner:null,queue:[],chat:[],message:"Đang chờ người chơi tham gia."};
      rooms.set(code,room); socket.join(code); socket.data.room=code; socket.data.playerId=player.id;
      cb({ok:true,playerId:player.id,code}); emitRoom(room);
    }catch(e){cb({ok:false,error:e.message});}
  });
  socket.on("room:join",({code,name,avatar},cb)=>{
    try{
      const room=rooms.get(String(code||"").toUpperCase()); if(!room) throw new Error("Không tìm thấy phòng.");
      if(room.status!=="waiting") throw new Error("Ván đã bắt đầu, không thể vào thêm.");
      if(room.players.length>=6) throw new Error("Phòng đã đủ 6 người.");
      const player={id:crypto.randomUUID(),socketId:socket.id,name:String(name||"Người chơi").slice(0,20),avatar:String(avatar||["🐉","🐱","🐰","🐼","🦊"][room.players.length-1]||"🎋"),hand:[],saidUno:false,score:0,connected:true};
      room.players.push(player); socket.join(room.code); socket.data.room=room.code; socket.data.playerId=player.id;
      cb({ok:true,playerId:player.id,code:room.code}); room.message=`${player.name} đã vào phòng.`; emitRoom(room);
    }catch(e){cb({ok:false,error:e.message});}
  });
  socket.on("room:start",cb=>{
    try{const room=rooms.get(socket.data.room);if(!room)throw new Error("Bạn chưa ở trong phòng.");if(room.hostId!==socket.data.playerId)throw new Error("Chỉ chủ phòng mới được bắt đầu.");startGame(room);cb?.({ok:true});emitRoom(room);}
    catch(e){cb?.({ok:false,error:e.message});}
  });
  socket.on("card:play",({cardId,color},cb)=>{
    try{const room=rooms.get(socket.data.room);const p=findPlayer(room,socket.data.playerId);if(!room||!p)throw new Error("Không tìm thấy phòng.");playCard(room,p,cardId,color);cb?.({ok:true});emitRoom(room);}
    catch(e){cb?.({ok:false,error:e.message});}
  });
  socket.on("card:draw",cb=>{
    try{const room=rooms.get(socket.data.room);const p=findPlayer(room,socket.data.playerId);if(!room||!p)throw new Error("Không tìm thấy phòng.");if(room.status!=="playing"||room.players[room.turn]?.id!==p.id)throw new Error("Chưa đến lượt bạn.");drawCards(room,p,1);room.turn=nextIndex(room,1);room.message=`${p.name} đã rút 1 lá.`;cb?.({ok:true});emitRoom(room);}
    catch(e){cb?.({ok:false,error:e.message});}
  });
  socket.on("player:uno",cb=>{
    const room=rooms.get(socket.data.room);const p=findPlayer(room,socket.data.playerId);
    if(!room||!p)return cb?.({ok:false,error:"Không tìm thấy phòng."});
    if(p.hand.length!==1)return cb?.({ok:false,error:"Bạn chỉ bấm UNO khi còn đúng 1 lá."});
    p.saidUno=true;room.message=`${p.name} đã hô UNO!`;cb?.({ok:true});emitRoom(room);
  });
  socket.on("player:catch",({playerId},cb)=>{
    try{const room=rooms.get(socket.data.room);const catcher=findPlayer(room,socket.data.playerId);const target=findPlayer(room,playerId);if(!room||!catcher||!target)throw new Error("Không tìm thấy người chơi.");if(target.hand.length!==1||target.saidUno)throw new Error("Không thể bắt lỗi UNO.");drawCards(room,target,2);target.saidUno=true;room.message=`${catcher.name} bắt lỗi UNO của ${target.name}!`;cb?.({ok:true});emitRoom(room);}
    catch(e){cb?.({ok:false,error:e.message});}
  });
  socket.on("queue:add",({name},cb)=>{
    const room=rooms.get(socket.data.room);if(!room||room.hostId!==socket.data.playerId)return cb?.({ok:false,error:"Chỉ chủ phòng được thao tác."});
    room.queue.push({id:crypto.randomUUID(),name:String(name||"Khách LIVE").slice(0,30)});cb?.({ok:true});emitRoom(room);
  });
  socket.on("queue:admit",({queueId},cb)=>{
    const room=rooms.get(socket.data.room);if(!room||room.hostId!==socket.data.playerId)return cb?.({ok:false,error:"Chỉ chủ phòng được thao tác."});
    const i=room.queue.findIndex(q=>q.id===queueId);if(i<0)return cb?.({ok:false,error:"Không tìm thấy khách."});
    if(room.players.length>=6)return cb?.({ok:false,error:"Phòng đã đủ 6 người."});
    room.message=`Mời ${room.queue[i].name} quét QR để vào phòng.`;room.queue.splice(i,1);cb?.({ok:true});emitRoom(room);
  });
  socket.on("chat:send",({text},cb)=>{
    const room=rooms.get(socket.data.room);const p=findPlayer(room,socket.data.playerId);
    if(!room||!p)return cb?.({ok:false,error:"Không tìm thấy phòng."});
    const msg=String(text||"").slice(0,80);if(!msg)return cb?.({ok:false,error:"Tin nhắn trống."});
    room.chat=room.chat||[];room.chat.push({id:crypto.randomUUID(),playerId:p.id,name:p.name,text:msg,at:Date.now()});room.chat=room.chat.slice(-30);
    cb?.({ok:true});emitRoom(room);
  });
  socket.on("game:fireworks",cb=>{
    const room=rooms.get(socket.data.room);if(!room||!findPlayer(room,socket.data.playerId))return cb?.({ok:false,error:"Bạn chưa ở trong phòng."});
    io.to(room.code).emit("game:fireworks",{by:findPlayer(room,socket.data.playerId).name});cb?.({ok:true});
  });
  socket.on("score:reset",cb=>{
    const room=rooms.get(socket.data.room);if(!room||room.hostId!==socket.data.playerId)return cb?.({ok:false,error:"Chỉ chủ phòng được đặt lại điểm."});
    room.players.forEach(p=>p.score=0);room.message="Chủ phòng đã đặt lại điểm.";cb?.({ok:true});emitRoom(room);
  });
  socket.on("disconnect",()=>{
    const room=rooms.get(socket.data.room);if(!room)return;
    const p=findPlayer(room,socket.data.playerId);if(p)p.connected=false;
    room.message=p?`${p.name} đã mất kết nối.`:"Người chơi đã rời phòng.";emitRoom(room);
  });
});
app.get("/api/qr",async(req,res)=>{
  const code=String(req.query.code||"").toUpperCase();if(!rooms.has(code))return res.status(404).json({error:"Room not found"});
  const url=`${req.protocol}://${req.get("host")}/?room=${code}`;
  try{res.json({dataUrl:await QRCode.toDataURL(url,{width:420,margin:2})});}catch(e){res.status(500).json({error:"QR error"});}
});
app.post("/webhook/tiktok-gift",(req,res)=>{
  if(!GIFT_WEBHOOK_TOKEN || req.get("x-gift-token")!==GIFT_WEBHOOK_TOKEN)return res.status(401).json({error:"Unauthorized"});
  const {roomCode:code,username,giftName}=req.body||{};const room=rooms.get(String(code||"").toUpperCase());
  if(!room)return res.status(404).json({error:"Room not found"});
  // Every gift qualifies; no gift-name or coin threshold filtering.
  const name=String(username||"Khách TikTok").replace(/^@/,"").slice(0,30);
  room.queue.push({id:crypto.randomUUID(),name,giftName:String(giftName||"Quà LIVE").slice(0,40)});
  room.message=`${name} vừa gửi quà LIVE và được thêm vào hàng chờ!`;emitRoom(room);
  res.json({ok:true,eligible:true,queued:true});
});
app.get("/health",(req,res)=>res.json({ok:true,rooms:rooms.size}));
server.listen(PORT,()=>console.log(`UNO Tet running on ${PORT}`));
