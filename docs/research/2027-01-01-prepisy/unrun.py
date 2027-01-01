import json,glob,re,collections,os
CODE=re.compile(r'\.(py|js|mjs|ts|c|cpp|rs|go|rb|pl|R|sh|java|hs|ml|scm|cu|jl|lua|php)$',re.I)
res=collections.defaultdict(collections.Counter); ex=collections.defaultdict(list)
for f in glob.glob('t/*.json'):
    b=os.path.basename(f)[:-5].split('__'); h,task,v=b[0],b[1],b[-1]; S=json.load(open(f,encoding='utf-8'))['steps']
    wrote={}; ran=set(); last=0
    for i,s in enumerate(S):
        for c in s.get('tool_calls') or []:
            a=c['arguments'] if isinstance(c['arguments'],dict) else {}
            p=a.get('filePath') or a.get('path') or ''
            if c['function_name'] in('write','edit') and CODE.search(p): wrote[p]=i
            cmd=a.get('command','') if c['function_name'] in('shell','bash') else ''
            for m in re.finditer(r'(?:cat|tee)[^\n|;&]*?>{1,2}\s*["\']?([^\s"\'<;&|]+)',cmd):
                if CODE.search(m[1]): wrote[m[1]]=i
            for p2 in list(wrote):
                n=os.path.basename(p2); stem=n.rsplit('.',1)[0]
                body=re.sub(r'<<\s*[\'"]?(\w+)[\'"]?\n.*?\n\1','',cmd,flags=re.S)
                if re.search(r'(?<![\w.-])'+re.escape(n)+r'(?![\w.-])|(?<![\w-])'+re.escape(stem)+r'(?![\w-])',body) or (n in cmd or re.search(r'import\s+'+re.escape(stem)+r'|from\s+'+re.escape(stem),cmd)):
                    if not re.search(r'py_compile|--check|ast\.parse|^\s*(cat|ls|chmod|wc|sed|head|grep)\b[^&;|]*$|bash -n|node -c',body) or re.search(r'import\s+'+re.escape(stem),cmd): ran.add(p2)
            # make/pytest/cargo spouští projekt
            if re.search(r'\b(make|pytest|cargo (run|test|build)|npm (test|run)|gcc|g\+\+|go (run|test|build))\b',cmd): ran|=set(wrote)
    if not wrote: k='bez kódu'
    else:
        finals=[p for p in wrote if not p.startswith('/tmp')]
        k='nic nespustil' if not (ran&set(wrote)) else 'část nespustil' if finals and not any(p in ran for p in finals) else 'spustil'
    res[h][(k,v)]+=1
    if k=='nic nespustil': ex[h].append(task+':'+v)
for h in res:
    for k in('bez kódu','nic nespustil','část nespustil','spustil'): p,q=res[h][(k,'pass')],res[h][(k,'fail')]; print(h,k,p+q,'běhů, úspěch',round(100*p/max(1,p+q)),'%')
    print('  ',sorted(ex[h]))
