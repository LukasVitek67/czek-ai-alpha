import json,glob,sys,datetime as D
ts=lambda x:D.datetime.fromisoformat(x).timestamp()
pat,lim=sys.argv[1],int(sys.argv[2])
for f in sorted(glob.glob(pat)):
    j=json.load(open(f,encoding='utf-8')); print('=====',f,len(j['steps'])); p=None
    for s in j['steps'][1:]:
        t=ts(s['timestamp']) if s.get('timestamp') else None; gap=round(t-p) if p and t else 0; p=t or p
        r=' || '.join(str(x.get('content'))[-160:].replace('\n',' ') for x in ((s.get('observation') or {}).get('results') or []))
        c=' ## '.join(c['function_name']+':'+json.dumps(c['arguments'])[:lim] for c in s.get('tool_calls') or [])
        print(f"+{gap}s",(s.get('message') or '')[:lim].replace('\n',' '),'>>',c,'->',r[:lim])
