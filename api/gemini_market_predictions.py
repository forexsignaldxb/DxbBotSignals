"""Owner-only Gemini scenario analysis over closed Exness candles. Analysis only."""
from __future__ import annotations
import json, math, os, threading, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timezone
from typing import Any

class GeminiPredictionError(RuntimeError):
    pass

SCENARIOS=("bullish_continuation","bearish_continuation","sideways_range","bullish_breakout","bearish_breakout","fakeout","reversal","no_trade")
SECONDS={"M1":60,"M3":180,"M5":300,"M10":600,"M15":900,"M30":1800,"H1":3600,"H2":7200,"H4":14400,"D1":86400,"W1":604800,"MN":2592000}
_CACHE={}
_LOCK=threading.Lock()

def _ema(values, period):
    if len(values)<period: return None
    value=sum(values[:period])/period
    alpha=2/(period+1)
    for current in values[period:]: value=alpha*current+(1-alpha)*value
    return value

def _features(rows, timeframe):
    closes=[float(x["close"]) for x in rows]; highs=[float(x["high"]) for x in rows]; lows=[float(x["low"]) for x in rows]
    ranges=[max(highs[i]-lows[i],abs(highs[i]-closes[i-1]),abs(lows[i]-closes[i-1])) for i in range(1,len(rows))]
    atrs=ranges[-14:]; atr14=sum(atrs)/len(atrs) if atrs else None
    changes=[closes[i]-closes[i-1] for i in range(1,len(closes))]
    gains=[max(0,x) for x in changes[-14:]]; losses=[max(0,-x) for x in changes[-14:]]
    gain=sum(gains)/max(1,len(gains)); loss=sum(losses)/max(1,len(losses))
    rsi=100-100/(1+gain/loss) if loss else (100 if gain else 50)
    e9,e21,e50=_ema(closes,9),_ema(closes,21),_ema(closes,50)
    prior=closes[-6] if len(closes)>=6 else closes[0]
    bias="BULLISH" if e9 and e21 and closes[-1]>e9>e21 else "BEARISH" if e9 and e21 and closes[-1]<e9<e21 else "SIDEWAYS"
    last=rows[-1]
    return {
      "timeframe":timeframe,"closed_candles":len(rows),
      "latest_closed_candle_utc":datetime.fromtimestamp(last["timestamp"]/1000,tz=timezone.utc).isoformat(),
      "last_close":round(closes[-1],8),"ema_9":round(e9,8) if e9 is not None else None,
      "ema_21":round(e21,8) if e21 is not None else None,"ema_50":round(e50,8) if e50 is not None else None,
      "rsi_14":round(rsi,2),"atr_14":round(atr14,8) if atr14 is not None else None,
      "atr_percent":round(atr14/closes[-1]*100,4) if atr14 and closes[-1] else None,
      "six_candle_momentum_percent":round((closes[-1]/prior-1)*100,4) if prior else 0,
      "trend_alignment":bias,"recent_20_candle_high":round(max(highs[-20:]),8),
      "recent_20_candle_low":round(min(lows[-20:]),8),"recent_50_candle_high":round(max(highs[-50:]),8),
      "recent_50_candle_low":round(min(lows[-50:]),8),
      "last_12_closed_candles":[{"time":x["timestamp"],"open":round(x["open"],8),"high":round(x["high"],8),"low":round(x["low"],8),"close":round(x["close"],8)} for x in rows[-12:]]
    }

_SCHEMA={"type":"object","properties":{
 "market_bias":{"type":"string","enum":["BULLISH","BEARISH","SIDEWAYS","UNCERTAIN"]},
 "confidence":{"type":"string","enum":["LOW","MEDIUM","HIGH"]},"time_horizon":{"type":"string"},"summary":{"type":"string"},
 "scenario_likelihoods":{"type":"object","properties":{k:{"type":"number"} for k in SCENARIOS},"required":list(SCENARIOS),"additionalProperties":False},
 "scenario_details":{"type":"array","items":{"type":"object","properties":{
   "scenario":{"type":"string","enum":list(SCENARIOS)},"trigger":{"type":"string"},"invalidation":{"type":"string"},"reasoning":{"type":"string"}},
   "required":["scenario","trigger","invalidation","reasoning"],"additionalProperties":False}},
 "key_risks":{"type":"array","items":{"type":"string"}},"no_trade_conditions":{"type":"array","items":{"type":"string"}}
},"required":["market_bias","confidence","time_horizon","summary","scenario_likelihoods","scenario_details","key_risks","no_trade_conditions"],"additionalProperties":False}

def _call_gemini(symbol,timeframe,features):
    key=(os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if not key: raise GeminiPredictionError("Gemini is not configured. Add GEMINI_API_KEY to the dxb-bot-signals-api Render environment.")
    model=(os.getenv("GEMINI_MARKET_PREDICTIONS_MODEL") or "gemini-3.8-flash").strip()
    prompt={"instrument":symbol,"timeframe":timeframe,"evidence_source":"Exness broker Bid OHLC candles","market_features":features,
      "rules":[
       "Assess plausible near-term paths using only the supplied closed-candle evidence.",
       "Assign the eight competing scenario likelihood weights so they sum to 100. These are subjective conditional AI estimates, not calibrated probabilities or historical win rates.",
       "Scenarios: bullish continuation, bearish continuation, sideways range, bullish breakout, bearish breakout, fakeout, reversal, no-trade/uncertain.",
       "Do not invent news, order flow, volume, prices, indicators or macro facts. Volume is not supplied.",
       "Only cite numeric levels present in the supplied evidence. Give triggers and invalidation conditions.",
       "No entry, stop loss, take profit, lot sizing, execution instruction or guarantee.",
       "Use UNCERTAIN and LOW confidence when evidence conflicts or is insufficient.",
       "This is separate from DXB signals. Never publish a signal or place an order."
      ]}
    # Gemini structured output supports a JSON Schema subset; omit unsupported keywords.
    def clean_schema(value):
      if isinstance(value,dict):
        return {k:clean_schema(v) for k,v in value.items() if k!="additionalProperties"}
      if isinstance(value,list): return [clean_schema(v) for v in value]
      return value
    body={"contents":[{"role":"user","parts":[{"text":json.dumps(prompt,separators=(",",":"),ensure_ascii=False)}]}],
      "generationConfig":{"temperature":0.15,"topP":0.8,"maxOutputTokens":2400,
        "responseMimeType":"application/json","responseJsonSchema":clean_schema(_SCHEMA)}}
    url="https://generativelanguage.googleapis.com/v1beta/models/"+urllib.parse.quote(model,safe="-")+":generateContent"
    req=urllib.request.Request(url,data=json.dumps(body).encode(),headers={
      "content-type":"application/json","x-goog-api-key":key,"accept":"application/json",
      "user-agent":"DXB-BOT-SIGNALS/1.0"},method="POST")
    payload=None
    for attempt in range(2):
      try:
        with urllib.request.urlopen(req,timeout=70) as response: payload=json.loads(response.read().decode())
        break
      except urllib.error.HTTPError as exc:
        if exc.code in (401,403): raise GeminiPredictionError("Google rejected the Gemini API key or project permissions.")
        if exc.code==429: raise GeminiPredictionError("Gemini free-tier or project rate limit reached. Wait briefly and retry.")
        if exc.code in (500,502,503,504) and attempt==0:
          time.sleep(1.5)
          continue
        raise GeminiPredictionError("Gemini API request failed (HTTP "+str(exc.code)+").")
      except Exception as exc:
        if attempt==0:
          time.sleep(1.5)
          continue
        raise GeminiPredictionError("Could not reach Gemini API ("+type(exc).__name__+").")
    if payload is None: raise GeminiPredictionError("Gemini did not return a response.")
    candidates=payload.get("candidates",[])
    parts=(candidates[0].get("content",{}).get("parts",[]) if candidates else [])
    text="".join(x.get("text","") for x in parts if isinstance(x,dict) and isinstance(x.get("text"),str))
    try: result=json.loads(text)
    except Exception: raise GeminiPredictionError("Gemini returned no valid structured prediction.")
    if not isinstance(result,dict): raise GeminiPredictionError("Gemini returned an invalid prediction object.")
    return result,model

def generate_market_prediction(symbol,timeframe,market):
    timeframe=str(timeframe).upper()
    if timeframe not in SECONDS: raise GeminiPredictionError("Unsupported timeframe.")
    now_ms=int(time.time()*1000); seconds=SECONDS[timeframe]; rows=[]
    for row in market.get("candles",[]) if isinstance(market,dict) else []:
      try:
        stamp=int(float(row["timestamp"])); stamp=stamp if stamp>10**12 else stamp*1000
        values={k:float(row[k]) for k in ("open","high","low","close")}
        if stamp+seconds*1000>now_ms or not all(math.isfinite(v) and v>0 for v in values.values()): continue
        if values["high"]<max(values["open"],values["close"],values["low"]) or values["low"]>min(values["open"],values["close"],values["high"]): continue
        rows.append({"timestamp":stamp,**values})
      except (KeyError,TypeError,ValueError,OverflowError): continue
    rows=sorted({x["timestamp"]:x for x in rows}.values(),key=lambda x:x["timestamp"])
    if len(rows)<60: raise GeminiPredictionError("Exness supplied only "+str(len(rows))+" fully closed valid candles; at least 60 are required.")
    features=_features(rows[-500:],timeframe)
    cache_key=symbol+":"+timeframe+":"+str(rows[-1]["timestamp"])
    with _LOCK:
      cached=_CACHE.get(cache_key)
      if cached and time.time()-cached[0]<75:
        result=dict(cached[1]); result["cached"]=True; return result
    analysis,model=_call_gemini(symbol,timeframe,features)
    values={}
    for key in SCENARIOS:
      try: value=float(analysis["scenario_likelihoods"][key])
      except Exception: raise GeminiPredictionError("Gemini scenario likelihoods were incomplete.")
      if not math.isfinite(value): raise GeminiPredictionError("Gemini returned an invalid scenario likelihood.")
      values[key]=max(0,min(100,value))
    total=sum(values.values())
    if total<=0 or abs(total-100)>8: raise GeminiPredictionError("Gemini scenario likelihoods did not form a valid 100% distribution.")
    values={k:round(v*100/total,1) for k,v in values.items()}
    drift=round(100-sum(values.values()),1)
    if drift: values[max(values,key=values.get)]=round(max(values.values())+drift,1)
    details=[]; seen=set()
    for item in analysis.get("scenario_details",[]) if isinstance(analysis.get("scenario_details"),list) else []:
      if not isinstance(item,dict) or item.get("scenario") not in SCENARIOS or item["scenario"] in seen: continue
      seen.add(item["scenario"]); details.append({k:str(item.get(k,""))[:700] for k in ("scenario","trigger","invalidation","reasoning")})
    result={"symbol":symbol,"timeframe":timeframe,"generated_at":datetime.now(timezone.utc).isoformat(),"model":model,
      "market_bias":analysis.get("market_bias","UNCERTAIN"),"confidence":analysis.get("confidence","LOW"),
      "time_horizon":str(analysis.get("time_horizon",""))[:120],"summary":str(analysis.get("summary",""))[:1800],
      "scenario_likelihoods":values,"scenario_details":details,
      "key_risks":[str(x)[:500] for x in analysis.get("key_risks",[])[:8] if isinstance(x,str)],
      "no_trade_conditions":[str(x)[:500] for x in analysis.get("no_trade_conditions",[])[:8] if isinstance(x,str)],
      "market_evidence":features,"data_source":"Exness · closed Bid OHLC candles","closed_candle_only":True,"cached":False,
      "probability_note":"AI-estimated scenario weights only. Not calibrated probabilities, backtested win rates, or guarantees.",
      "safety_note":"Analysis only. No DXB signal is published and no broker order is placed."}
    with _LOCK:
      _CACHE[cache_key]=(time.time(),result)
      if len(_CACHE)>80:
        for old in sorted(_CACHE,key=lambda k:_CACHE[k][0])[:30]: _CACHE.pop(old,None)
    return result
