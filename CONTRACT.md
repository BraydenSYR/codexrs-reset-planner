# Management v2 · xiaoyu.reset-planner

The private page `assets/planner.html` uses `window.codexProxyPlugin.request({method: 'GET', path, query})`. `query` is a URLSearchParams string without the leading `?`. Decode `reply.body` (ArrayBuffer) as UTF-8 JSON. Non-200 replies return `{error: string}`. Timestamps are integer UTC Unix seconds. Unknown data is `null`, not zero.

```text
- accounts -> {accounts:[{id:string,name:string,plan:string|null,enabled:boolean}],partial:boolean}. server-side paginate, OpenAI OAuth only; omit clear emails, credentials, upstream ID. id = CodexRS host account ID, validate by membership before calls. Disabled selectable but not auto-queried.
- snapshot query id=<id>&fresh=0|1 -> {id,asOf:number,plan:string|null,subscription:{start:number|null,end:number,renew:boolean|null,observed:number|null}|null,quota:{observed:number|null,weekly:Window|null,short:Window|null}|null,inventory:{count:number,cards:[{expiry:number|null,type:string|null,status:string|null}],observed:number}|null,automation:{enabled:boolean,lead:number,threshold:number|null,next:number|null,result:string|null}|null,issues:string[]}. Window={period:number,reset:number|null,stale:boolean}. lead in minutes. Reading reset-credits may trigger native plan synchronization and OAuth renewal. Plugin never redeems nor changes settings, triggers no explicit refresh, no raw credential access. The backend accepts fresh=0 or 1 without forcing a refresh. Never synthesize missing info.
- Planner: solve(s), evaluate(s,times), windows(s,minSeconds=0); s={start,natural,end,period,expiries,resets?}. See ENGINE.md. Local exports use planner-2 with resets (1–32 unique UTC seconds strictly inside the period), otherwise planner-1. No extra resets are sent to the host.
```
