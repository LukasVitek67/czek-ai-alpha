"""Opt-in local Czek API benchmark. The server sees schema and task only.
No database files, no shell tools, no model responses saved. Python 3.11+.
"""
import json, os, random, re, sqlite3, sys, urllib.request, urllib.error
from itertools import groupby

TASKS = [
 ("customer_totals", "customers(id INTEGER PRIMARY KEY); orders(id INTEGER PRIMARY KEY, customer INTEGER, cents INTEGER, paid INTEGER); refunds(id INTEGER PRIMARY KEY, order_id INTEGER, cents INTEGER)",
  "For every customer, include those with no purchases, report customer id, paid order count and net paid cents after refunds on those orders only. Each order may have many partial refunds. Missing amounts count as zero. Sort by customer id."),
 ("coverage", "shifts(person INTEGER, lo INTEGER, hi INTEGER)",
  "Spoj překrývající se i navazující směny stejného člověka. Směny jsou polootevřené intervaly v minutách, ignoruj neplatné a neúplné. Vrať person, začátek a konec každého maximálního souvislého úseku. Seřaď podle člověka a začátku."),
 ("sequence", "events(id INTEGER PRIMARY KEY, device INTEGER, ts INTEGER, state TEXT)",
  "Return device, first timestamp, last timestamp and sample count for each uninterrupted run of at least two consecutive 'bad' samples. Within each device order rows by ts then id. A gap over 10 seconds or a non-bad sample including NULL interrupts a run. Sort by device and first sample order."),
 ("history", "jobs(id INTEGER PRIMARY KEY, team INTEGER); changes(id INTEGER PRIMARY KEY, job INTEGER, ts INTEGER, state TEXT)",
  "Ke každému týmu vrať team a počet jeho úloh, které byly otevřené v čase 50 včetně. Rozhoduje poslední změna stavu do té doby, při shodě času největší id. Úloha bez změny je otevřená, stav 'open' znamená otevřená, vše ostatní zavřená. Zahrň i týmy s nulou. Seřaď podle team.")
]
def fixture(i, seed):
    r = random.Random(seed)
    if i == 0:
        orders=[(n,r.randint(1,4),r.choice([None,100,100,400]),r.randint(0,1)) for n in range(1,19)]
        refunds=[(n,r.randint(1,18),r.choice([0,5,20,None])) for n in range(1,28)]
        expected=[]
        for c in range(1,6):
            paid={n:amt or 0 for n,j,amt,p in orders if c==j and p}
            expected.append((c,len(paid),sum(paid.values())-sum(v or 0 for _,j,v in refunds if j in paid)))
        return [[(c,) for c in range(1,6)],orders,refunds],expected
    if i==1:
        rows=[(0,1,16),(0,3,6),(0,10,20),(0,20,21),(0,22,25),(0,22,25),(0,None,1)]
        rows += [(r.randrange(1,5),r.randrange(42),r.randrange(42)) for _ in range(25)]
        expected=[]
        for p,a,b in sorted(x for x in rows if x[1]!=None and x[1]<x[2]):
            if expected and expected[-1][0]==p and expected[-1][2]>=a:
                expected[-1]=(p,expected[-1][1],max(b,expected[-1][2]))
            else: expected.append((p,a,b))
        return [rows],expected
    if i==2:
        rows=[(n,0,t,s) for n,(t,s) in enumerate([(0,'bad'),(10,'bad'),(10,None),(10,'bad'),(12,'bad'),(24,'bad'),(24,'bad')])]
        rows += [(n,r.randrange(1,4),r.randrange(100),r.choice(['bad','bad',None,'ok'])) for n in range(7,70)]
        expected=[]
        for d, group in groupby(sorted(rows,key=lambda x:(x[1],x[2],x[0])),key=lambda x:x[1]):
            run=[]
            for _,_,t,s in [*group,(0,0,0,None)]:
                if s!='bad' or run and t-run[-1]>10:
                    if len(run)>1: expected.append((d,run[0],run[-1],len(run)))
                    run=[]
                if s=='bad': run.append(t)
        return [rows],expected
    jobs=[(n,n%6) for n in range(1,25)]
    changes=[(n,r.randrange(1,21),r.choice([10,42,50,51]),r.choice(['open','done',None])) for n in range(50)]
    changes += [(100+n,n,50,'done') for n,t in jobs if t==5]
    last={j:s for _,j,t,s in sorted(changes,key=lambda x:(x[2],x[0])) if t<=50}
    return [jobs,changes],[(t,sum(last.get(n,'open')=='open' for n,k in jobs if k==t)) for t in range(6)]

def grade(i, query, seed):
    if len(query)>12000 or not re.match(r'(?i)^(select|with)\b',query): return 'format'
    tables,expected=fixture(i,seed)
    db=sqlite3.connect(':memory:')
    try:
        for schema,rows in zip(TASKS[i][1].split('; '),tables,strict=True):
            db.execute("CREATE TABLE "+schema)
            db.executemany("INSERT INTO "+schema.split('(')[0]+" VALUES ("+','.join('?'*len(rows[0]))+")",rows)
        db.execute('PRAGMA query_only=ON')
        db.execute('PRAGMA temp_store=MEMORY')
        db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH,65536)
        db.setlimit(sqlite3.SQLITE_LIMIT_EXPR_DEPTH,60)
        db.setlimit(sqlite3.SQLITE_LIMIT_COLUMN,32)
        db.setlimit(sqlite3.SQLITE_LIMIT_COMPOUND_SELECT,12)
        steps=iter(range(1500))
        db.set_progress_handler(lambda:next(steps,None) is None,1000)
        allowed={'ifnull','coalesce','nullif','count','min','max','sum','total','avg','abs','round','row_number','rank','dense_rank','lead','lag','first_value','last_value','iif','likely','unlikely','typeof','lower','upper'}
        def auth(code,a,b,db_name,source):
            ok=code in (sqlite3.SQLITE_READ,sqlite3.SQLITE_SELECT,sqlite3.SQLITE_RECURSIVE) or (code==sqlite3.SQLITE_FUNCTION and b.lower() in allowed)
            return sqlite3.SQLITE_OK if ok else sqlite3.SQLITE_DENY
        db.set_authorizer(auth)
        got=db.execute(query).fetchmany(len(expected)+1)
        return 'pass' if got==expected else 'wrong rows'
    except sqlite3.Error as e: return 'restricted' if 'authorized' in str(e) else 'SQL error'
    finally: db.close()

def run(i,model,system):
    ident,schema,task=TASKS[i]
    prompt="SQLite. Return one executable read-only SELECT or WITH statement only. No markdown, no prose. Schema: "+schema+". "+task
    msg=[{'role':'system','content':system}] if system else []
    msg.append({'role':'user','content':prompt})
    req=urllib.request.Request('http://127.0.0.1:20139/v1/chat/completions',data=json.dumps(dict(model=model,messages=msg,max_tokens=2600,temperature=0)).encode(),headers={'Content-Type':'application/json'})
    row={'task':ident,'route':model,'guided':bool(system)}
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect()).open(req,timeout=65) as resp:
            body=json.loads(resp.read(1000000))
            row['model']=resp.headers.get('X-Zdarma-Model') or body.get('model')
        query=(body['choices'][0]['message'].get('content') or '').strip()
        row['finish']=body['choices'][0].get('finish_reason')
        if not query: row['shape']='empty'
        elif query.startswith(chr(96)*3): row['shape']='fenced'
        elif not re.match(r'(?i)^(select|with)\b',query): row['shape']='other'
        results=[grade(i,query,seed) for seed in range(12)]
        row.update(passed=results.count('pass'),failures=sorted(set(results)-{'pass'}))
    except urllib.error.HTTPError as e: row['error']=e.code
    except Exception as e: row['error']=type(e).__name__
    print(json.dumps(row),flush=True)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

if __name__=='__main__':
    assert grade(0,'DELETE FROM customers',0)=='format'
    assert grade(0,"SELECT load_extension('example')",0)=='restricted'
    assert grade(0,'SELECT 1; SELECT 2',0)=='SQL error'
    # Known-good queries cross-check the independent oracle and authorizer.
    controls = [
      '''SELECT c.id,count(o.id),coalesce(sum(coalesce(o.cents,0)-coalesce((select sum(r.cents) from refunds r where r.order_id=o.id),0)),0)
         FROM customers c left join orders o on o.customer=c.id and o.paid=1 GROUP BY c.id ORDER BY c.id''',
      '''WITH r AS (select distinct person,lo,hi from shifts where lo<hi),
         b AS (select *,max(hi) over(partition by person order by lo,hi rows between unbounded preceding and 1 preceding) prior from r),
         g AS (select *,sum(case when prior>=lo then 0 else 1 end) over(partition by person order by lo,hi) grp from b)
         select person,min(lo),max(hi) from g group by person,grp order by person,min(lo)''',
      '''WITH b AS (select *,lag(ts) over w prior,lag(state) over w prev from events window w as(partition by device order by ts,id)),
         g AS (select *,sum(case when prev='bad' and ts-prior<=10 then 0 else 1 end) over(partition by device order by ts,id) grp from b)
         select device,min(ts),max(ts),count(*) from g where state='bad' group by device,grp having count(*)>=2 order by device,grp''',
      '''SELECT team,sum(coalesce((select case when state='open' then 1 else 0 end from changes c where c.job=j.id and ts<=50 order by ts desc,id desc limit 1),1)) from jobs j group by team order by team'''
    ]
    for i,control in enumerate(controls):
        for seed in range(12):
            assert grade(i,control,seed)=='pass',(i,seed)
            assert grade(i,'SELECT 42',seed)=='wrong rows'
    if os.getenv('CZEK_LIVE_SQL')=='1':
        hint=os.getenv('CZEK_SQL_EXPERIMENT','').strip() if '--guided' in sys.argv or '--paired' in sys.argv else ''
        if '--guided' in sys.argv or '--paired' in sys.argv: assert hint
        for i in range(len(TASKS)):
            for model in os.environ['CZEK_SQL_ROUTES'].split(','):
                variants=['',hint] if '--paired' in sys.argv else [hint]
                for system in variants[::(-1 if i%2 else 1)]: run(i,model,system)
    else: print('Offline fixtures and read-only checks passed')
