import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";

const endpoint="https://api.devnet.solana.com";
const connection=new Connection(endpoint,"confirmed");
const program=new PublicKey("6qKr2NLNppax423yCcBnoAx918NQBQEAZutRL8w6HxZx");
const mint=new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const signer=path=>Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path,"utf8"))));
const assoc=owner=>getAssociatedTokenAddressSync(mint,owner,true);
const pda=(...seeds)=>PublicKey.findProgramAddressSync(seeds,program)[0];
const position=(market,owner)=>pda(Buffer.from("position"),market.toBuffer(),owner.toBuffer());
const meta=(pubkey,isWritable=false,isSigner=false)=>({pubkey,isWritable,isSigner});
const ix=(accounts,data)=>new TransactionInstruction({programId:program,keys:accounts,data});
const microUnits=(text,decimals)=>{
  const parts=String(text).match(/^([0-9]+)(?:\.([0-9]+))?$/);
  if(!parts || (parts[2]?.length||0)>decimals)throw Error("Invalid decimal amount.");
  return BigInt(parts[1])*10n**BigInt(decimals)+BigInt((parts[2]||"").padEnd(decimals,"0"));
};
async function send(payer,instructions,others=[]){
  const signature=await sendAndConfirmTransaction(connection,new Transaction().add(...instructions),[payer,...others],{commitment:"confirmed"});
  return {signature,explorer:"https://explorer.solana.com/tx/"+signature+"?cluster=devnet"};
}
async function show(market){
  const entry=await connection.getAccountInfo(market,"confirmed");
  if(!entry?.owner.equals(program)||entry.data.subarray(0,8).toString()!=="OUTLOOK1")throw Error("Market unavailable on devnet.");
  const {data}=entry;
  const vault=new PublicKey(data.subarray(8,40));
  const token=await connection.getTokenAccountBalance(vault,"confirmed");
  return {market:market.toBase58(),vault:vault.toBase58(),threshold:Number(data.readBigInt64LE(40))/1e8,
    closes:new Date(Number(data.readBigInt64LE(48))*1000).toISOString(),quoteBps:data.readUInt16LE(56),
    status:["Open","YES","NO","Void"][data[58]],outcomePrice:data[58]===1||data[58]===2?Number(data.readBigInt64LE(59))/1e8:null,
    collateral:token.value.uiAmountString};
}

async function run([command,...args]){
  if(command==="show"&&args.length===1)return show(new PublicKey(args[0]));
  if(command==="create"&&args.length===4){
    const [path,threshold,closes,quoteBps]=args;
    const payer=signer(path);
    const closeMilliseconds=Date.parse(closes);
    if(!closes.endsWith("Z")||!Number.isFinite(closeMilliseconds)||!/^\d+$/.test(quoteBps))throw Error("Provide a UTC close timestamp and integer quote basis points.");
    const nonce=randomBytes(8);
    const market=pda(Buffer.from("market"),payer.publicKey.toBuffer(),nonce);
    const vault=assoc(market);
    const data=Buffer.alloc(27);
    nonce.copy(data,1);
    data.writeBigInt64LE(microUnits(threshold,8),9);
    data.writeBigInt64LE(BigInt(Math.floor(closeMilliseconds/1000)),17);
    data.writeUInt16LE(Number(quoteBps),25);
    const receipt=await send(payer,[createAssociatedTokenAccountIdempotentInstruction(payer.publicKey,vault,market,mint),
      ix([meta(payer.publicKey,true,true),meta(market,true),meta(vault),meta(SystemProgram.programId)],data)]);
    return {...receipt,...await show(market)};
  }
  if(command==="pair"&&args.length===4){
    const [yesPath,noPath,marketAddress,amount]=args;
    const market=new PublicKey(marketAddress);
    const yes=signer(yesPath);
    const no=signer(noPath);
    const data=Buffer.alloc(9);
    data[0]=1;
    data.writeBigUInt64LE(microUnits(amount,6),1);
    return send(yes,[ix([meta(market),meta(assoc(market),true),meta(yes.publicKey,true,true),meta(no.publicKey,false,true),
      meta(assoc(yes.publicKey),true),meta(assoc(no.publicKey),true),meta(position(market,yes.publicKey),true),
      meta(position(market,no.publicKey),true),meta(mint),meta(TOKEN_PROGRAM_ID),meta(SystemProgram.programId)],data)],[no]);
  }
  if((command==="resolve"&&args.length===3)||(command==="void"&&args.length===2)){
    const [path,marketAddress,oracleAddress]=args;
    const market=new PublicKey(marketAddress);
    const accounts=[meta(market,true)];
    if(oracleAddress)accounts.push(meta(new PublicKey(oracleAddress)));
    return send(signer(path),[ix(accounts,Buffer.from([command==="resolve"?2:3]))]);
  }
  if(command==="claim"&&args.length===2){
    const [path,marketAddress]=args;
    const payer=signer(path);
    const market=new PublicKey(marketAddress);
    const destination=assoc(payer.publicKey);
    return send(payer,[createAssociatedTokenAccountIdempotentInstruction(payer.publicKey,destination,payer.publicKey,mint),
      ix([meta(market),meta(assoc(market),true),meta(payer.publicKey,false,true),meta(destination,true),
        meta(position(market,payer.publicKey),true),meta(mint),meta(TOKEN_PROGRAM_ID)],Buffer.from([4]))]);
  }
  throw Error("Usage: show MARKET | create PAYER THRESHOLD UTC_CLOSE QUOTE_BPS | pair YES_KEY NO_KEY MARKET USDC_AMOUNT | resolve PAYER MARKET PYTH_UPDATE | void PAYER MARKET | claim WINNER_KEY MARKET");
}

try { console.log(JSON.stringify(await run(process.argv.slice(2)),null,2)); }
catch (error) { console.error(error.message); process.exitCode=1; }
