import test from "node:test";
import assert from "node:assert/strict";
import {automaticEligible} from "../worker.mjs";
import {plan} from "../providers.mjs";
const user=content=>({role:"user",content});
const reply=content=>({role:"assistant",content,characterId:"p"});
const previous={...reply("Private caption"),extra:{chromaLikeness:true,likenessCast:["p","unknown"],
  attachments:[{type:"image",prompt:"Private description",url:"private.png"}]}};
const check=(rows,mode="conversation",config={initiative:"off",story:"photos"})=>automaticEligible(rows,mode,config);

test("indirect visual requests and actual sends reach the writer even during a cooldown",()=>{
 for(const [line,response] of [
   ["Show me your outfit.","Here you go!"],["Show me your friend","Here's Ren!"],
   ["Let me see what you’re wearing.","Okay!"],["Can I see how it looks on you?","Sure!"],
   ["I'd love to see you in that dress.","Here I am."],["How is the trip?","📸 Here I am by the lake."],
   ["How did it turn out?","[Image attached]"],["How are things?","*sends you a snap from the beach*"],
   ["Can I see?","*sends it to you*"],["What do you look like?","Here you go!"],
   ["Would you show me both of you?","OK"],["Ready?","*uploads an image*"]
 ])assert.equal(check([previous,user(line),reply(response)]),true,line+" / "+response);
});

test("short answers need a recent visible photo offer or a related picture",()=>{
 for(const text of ["Yes please!","Send me one","I'd love to see it","Go ahead","Show me!"]){
   assert.ok(check([reply("Want a selfie?"),user(text),reply("Here you go.")]),text);
   assert.ok(!check([reply("Want a coffee?"),user(text),reply("Here you go.")]),text);
 }
 assert.ok(check([reply("I have some photos from the trip."),user("Send me one"),reply("Sure.")]));
 assert.ok(check([reply("Want to see my new coat?"),user("Yes please!"),reply("Here you go!")]));
 assert.ok(check([{...user("Send me a picture like this one"),extra:{attachments:[{type:"image"}]}},reply("Sure!")]));
 assert.ok(check([previous,user("Both of you this time!"),reply("OK")]));
 assert.ok(!check([previous,user("Yes please!"),reply("OK")]));
 assert.ok(!check([reply("Want a photo?"),user("No thanks"),reply("Want coffee?"),user("Yes please!"),reply("OK")]));
});

test("narrator cues survive photos-only settings, while story off stays off",()=>{
 for(const content of ["*poses for the camera*","*click* *click*","The shutter clicks.","She photographs Ren."]){
  const rows=[previous,user("Ready?"),{role:"narrator",content}];
  for(const mode of ["roleplay","game"]){
   assert.ok(check(rows,mode),content);
   assert.equal(check(rows,mode,{story:"off"}),false);
  }
 }
});

test("don't reuse a fulfilled request, a refusal, a mere reaction or unrelated words",()=>{
 for(const rows of [
   [user("Send a photo"),previous,reply("Thanks!")],[user("Send a photo"),reply("Not now. Maybe tomorrow.")],
   [user("How are things?"),reply("I’ll send a selfie tomorrow.")],
   [user("Please don't show me your outfit."),reply("Okay.")],
   [user("Please don’t send me a picture"),reply("No photos, I promise.")],
   [user("I love that photo"),reply("Thanks!")],[user("One shot of espresso"),reply("Sure.")],
   [user("I got your picture"),reply("Great!")],[user("Did you get my photo?"),reply("Yes.")],
   [user("Can you take a picture?"),reply("I can’t right now.")],[user("Send me a picture"),reply("I'd rather not.")],
   [user("How do I record a video?"),reply("Step one.")],[user("Can I get a shot of espresso?"),reply("Sure.")],
   [user("That broke the record"),reply("I know.")],[user("Show me how to repair this"),reply("Step one.")],
   [user("Let me see if I can help."),reply("Thanks!")],[user("How's work?"),reply("Busy.")],
   [user("Hi"),reply('Hello <handy img="show me your outfit 📸"/>')],
   [{...reply("Want a selfie?"),extra:{hiddenFromAI:true}},user("Yes please"),reply("OK")]
 ])assert.equal(check(rows),false,rows.map(x=>x.content).join(" / "));
});

test("minimum gaps match the original client for unprompted opportunities",()=>{
 for(const [mode,config,gap] of [["conversation",{initiative:"sometimes"},6],["conversation",{initiative:"often"},3],
   ["roleplay",{story:"moments"},3],["game",{story:"often"},2]]){
  const rows=[previous,...Array(gap-1).fill(reply("Exploring a new place."))];
  assert.equal(check(rows,mode,config),false);
  assert.equal(check([...rows,reply("Here we are!")],mode,config),true);
  assert.equal(check([...rows,user("Send a photo"),reply("Sure")],mode,config),true);
 }
});

test("the writer sees previous delivery and known cast, never hidden turns or prior generated text and attachment details",async()=>{
 const rows=[{...user("Private chat"),extra:{hiddenFromAICharacterIds:["p"]}},previous,user("Show me your friend."),reply("OK")];
 let input;
 await plan({provider:"nanogpt",writer:"mock",textKey:"x"},rows,[{id:"p",name:"Pat"}],"conversation",null,async(_,opts)=>{
   input=JSON.parse(JSON.parse(opts.body).messages[1].content);
   return Response.json({choices:[{message:{content:'{"picture":false}'}}]});
 },{},false,null,{capture:true});
 assert.equal(input.recent[0].hasPicture,true);
 assert.deepEqual(input.recent[0].pictured,["p"]);
 assert.doesNotMatch(JSON.stringify(input),/private|unknown/i);
});
