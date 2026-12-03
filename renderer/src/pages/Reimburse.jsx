import React,{useEffect,useState} from 'react';
import {Thumb,Modal,Detail,money,filesFromDrop,isFileDrop} from './shared.jsx';
import WordPreview from '../components/WordPreview.jsx';
const invoiceFilters = [
 ['pending','待处理'],['review','待核对'],['ready','材料齐全'],['exported','已导出'],
 ['printed','已打印'],['all','全部发票'],['deleted','已删除'],
];
const needsProcessing = invoice => !invoice.printed_at && !invoice.exported_at;

export default function Reimburse({settings,revision,onSettingsChange}){
 const [all,setAll]=useState({invoices:[],screenshots:[]}),[recs,setRecs]=useState([]),[selected,setSelected]=useState([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[filter,setFilter]=useState('pending'),[search,setSearch]=useState(''),[detail,setDetail]=useState(null),[pairId,setPairId]=useState(null),[printers,setPrinters]=useState([]),[printer,setPrinter]=useState(''),[batches,setBatches]=useState([]),[showHistory,setShowHistory]=useState(false),[preview,setPreview]=useState(null),[drag,setDrag]=useState(false),[printMode,setPrintMode]=useState('invoices');
 const [exportedPackage,setExportedPackage]=useState(null);
 const [changingLayout,setChangingLayout]=useState(false);
 const [deleteIds,setDeleteIds]=useState([]);const deletedView=filter==='deleted';
 const load=async()=>{const [data,r,b]=await Promise.all([window.api.listMaterials(),window.api.recommend(),window.api.printBatches()]);setAll(data);setRecs(r);setBatches(b);setSelected(previous=>previous.filter(id=>data.invoices.some(i=>i.id===id)));};
 useEffect(()=>{load().catch(e=>setMessage(e.message));},[revision]);
 useEffect(()=>{window.api.listPrinters().then(p=>{setPrinters(p);setPrinter(p.find(x=>x.isDefault)?.name||p[0]?.name||'');}).catch(e=>setMessage('读取打印机失败：'+e.message));},[]);
 async function task(fn){setBusy(true);setMessage('');try{await fn();await load();}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 async function importFiles(paths){if(!paths.length)return;await task(async()=>{const result=await window.api.importDropped(paths,'payment');setMessage(result.warning||'导入完成：新增 '+result.records.filter(r=>!r.duplicate).length+' 份，跳过重复 '+result.records.filter(r=>r.duplicate).length+' 份');});}
 const drop=(event,invoiceId=null)=>{event.preventDefault();event.stopPropagation();setDrag(false);if(busy){setMessage('正在处理上一批文件，请稍候再拖入');return;}task(async()=>{const items=await filesFromDrop(event);const r=await window.api.importDropped(items,'payment',invoiceId);setMessage(r.warning||(r.bound?'截图已导入并关联':'导入完成：新增 '+r.records.filter(x=>!x.duplicate).length+' 份，重复 '+r.records.filter(x=>x.duplicate).length+' 份'));if(invoiceId&&!r.bound)setPairId(invoiceId);});};
 const shots=all.screenshots.filter(s=>s.purpose==='payment'),unpaired=shots.filter(s=>!s.invoice_id);
 const shotsById=new Map(shots.map(shot=>[shot.id,shot]));
 const printable=i=>/\.pdf$/i.test(i.file_path);
 const ready=i=>printable(i)&&shotsById.get(i.screenshot_id)?.payment_state==='ok';
 const filterMatches={
  pending:needsProcessing, review:i=>!ready(i), ready, exported:i=>Boolean(i.exported_at),
  printed:i=>Boolean(i.printed_at), all:()=>true, deleted:()=>true,
 };
 const invoices=(deletedView?all.deletedInvoices||[]:all.invoices).filter(i=>filterMatches[filter](i)&&(!search||[i.seller,i.amount,i.issue_date,i.invoice_no,i.invoice_type].join(' ').includes(search)));
 const chosen=all.invoices.filter(i=>selected.includes(i.id)&&(filter!=='pending'||needsProcessing(i)));
 const chosenIds=chosen.map(i=>i.id);
 const missingPayments=chosen.filter(i=>!ready(i)).length;
 const missingPrint=printMode==='complete'?missingPayments:chosen.filter(i=>!printable(i)).length;
 const outputBusy=busy||changingLayout;
 const canExport=chosenIds.length>0&&missingPayments===0;
 const canPreview=chosenIds.length>0&&chosen.every(invoice=>shotsById.has(invoice.screenshot_id));
 const toggle=id=>setSelected(prev=>prev.includes(id)?prev.filter(v=>v!==id):[...prev,id]);
 const bind=(id,sid)=>task(async()=>{await window.api.bindPayment(id,sid);setPairId(null);});
 const pairInvoice=all.invoices.find(i=>i.id===pairId);
 const choices=pairInvoice?[...unpaired].sort((a,b)=>(recs.find(r=>r.invoiceId===pairId&&r.screenshotId===b.id)?.score||0)-(recs.find(r=>r.invoiceId===pairId&&r.screenshotId===a.id)?.score||0)):[];
 async function print(){await task(async()=>{
  const result=await window.api.printBatch(chosenIds,printer,printMode,settings.wordPerPage);
  setSelected(previous=>previous.filter(id=>!result.jobs.some(job=>job.invoice_id===id&&job.state==='submitted')));
  setMessage(result.status==='submitted'?'已提交 '+result.jobs.length+' 个单面打印任务，请在打印机取件。':'打印中断：'+result.error+'；已提交的任务不会自动重打。');
  setShowHistory(true);
 });}
 async function exportPackage(){await task(async()=>{
  const result=await window.api.exportElectronic(chosenIds,settings.wordPerPage);
  setSelected(previous=>previous.filter(id=>!chosenIds.includes(id)));
  setExportedPackage(result);
 });}
 async function changeLayout(perPage){
  setChangingLayout(true);
  try{onSettingsChange(await window.api.setSettings({wordPerPage:Number(perPage)}));}
  catch(error){setMessage(error.message);}
  finally{setChangingLayout(false);}
 }
 function requestDelete(ids){setMessage('');setDeleteIds(ids);}
 const confirmDelete=()=>task(async()=>{const result=await window.api.deleteInvoices(deleteIds);setDeleteIds([]);setSelected([]);setPairId(null);setDetail(null);setMessage('已删除 '+result.count+' 张发票，可在“已删除”中恢复。');});
 const restore=id=>task(async()=>{await window.api.restoreInvoices([id]);setMessage('发票已恢复，请重新核对并关联付款截图。');});
 return <div className="reimburse-drop-surface" onDragOver={e=>{if(isFileDrop(e)){e.preventDefault();setDrag(true);}}} onDrop={e=>{if(isFileDrop(e))drop(e);}}><section className={'panel import-strip '+(drag?'dragover':'')} onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();setDrag(true);}}} onDragLeave={()=>setDrag(false)} onDrop={e=>drop(e)}><div><h2>准备报销材料</h2><p>把发票 PDF 和手机付款截图拖到这里，或使用右侧按钮导入。</p></div><div className="actions"><button className="btn primary" disabled={busy} onClick={async()=>importFiles(await window.api.pickInvoices())}>导入发票</button><button className="btn" disabled={busy} onClick={async()=>importFiles(await window.api.pickScreenshots())}>导入付款截图</button><button className="btn" disabled={busy} onClick={()=>task(()=>window.api.pasteScreenshot('payment'))}>粘贴截图</button><button className="btn" disabled={busy} onClick={()=>task(async()=>{const r=await window.api.fetchAllMail();setMessage(r.errors?.length?r.errors.join('；'):r.message||'邮箱同步完成，新增 '+r.downloaded+' 份');})}>收取邮箱发票</button></div></section>
 <div className="summary-row"><span><b>{all.invoices.filter(needsProcessing).length}</b> 张待处理</span><span className="green"><b>{all.invoices.filter(ready).length}</b> 张材料齐全</span><span className="amber"><b>{all.invoices.filter(i=>!ready(i)).length}</b> 张待核对</span><span className="muted">按开票日期从新到旧排列</span></div>
 {message&&<div className="message" role="alert">{message}</div>}{busy&&<div className="working">正在处理，请稍候…</div>}
 <div className={'workspace '+(deletedView?'deleted-view':'')}><section className="invoice-section"><div className="section-heading"><div className="pills">{invoiceFilters.map(([value,label])=><button key={value} className={filter===value?'active':''} aria-pressed={filter===value} onClick={()=>{setFilter(value);if(value==='deleted'||deletedView)setSelected([]);}}>{label}</button>)}</div><input className="search" aria-label="查找发票" placeholder="查找商户、金额或日期" value={search} onChange={e=>setSearch(e.target.value)}/></div>{deletedView?<p className="muted">原件和打印历史保留，邮箱补扫不会重新导入。恢复后请重新关联付款截图。</p>:<div className="selection-actions"><button className="text-button" onClick={()=>setSelected(invoices.filter(i=>(printMode==='invoices'?printable(i):ready(i))&&!i.printed_at).map(i=>i.id))}>选中当前可打印的未打印发票</button><button className="text-button" onClick={()=>setSelected([])}>清空选择</button><button className="text-button danger" disabled={busy||!chosen.length} onClick={()=>requestDelete(chosen.map(i=>i.id))}>删除所选</button>{recs.some(r=>r.confident)&&<button className="text-button" disabled={busy} onClick={()=>task(async()=>{for(const r of recs.filter(r=>r.confident))await window.api.bindPayment(r.invoiceId,r.screenshotId);setMessage("已采纳推荐，请核对发票与付款图片后打印。");})}>采纳高匹配推荐（{recs.filter(r=>r.confident).length}）</button>}</div>}
 {!invoices.length&&<div className="empty-state"><span>▤</span><h3>{search?'没有符合搜索条件的发票':({deleted:'没有已删除的发票',pending:'没有待处理的发票',exported:'没有已导出的发票',printed:'没有已打印的发票'}[filter]||'此筛选下没有发票')}</h3>{filter==='pending'&&!search&&<p>可以导入发票，或在“全部发票”中查看已处理的材料。</p>}</div>}
 {deletedView&&<div className="deleted-list">{invoices.map(i=><article className="deleted-invoice" key={i.id} data-invoice-id={i.id}><div><h3>{i.seller||i.invoice_type||'待识别发票'} · {money(i.amount)}</h3><p>{i.issue_date||'日期待核对'} · {i.invoice_type||'发票'}{i.invoice_no?' · 票号 '+i.invoice_no:''}</p><small>删除于 {i.deleted_at} · {i.account_id?'邮箱获取':'本地导入'}</small></div><button className="btn" disabled={busy} onClick={()=>restore(i.id)}>恢复</button></article>)}</div>}
 {!deletedView&&<div className="invoice-grid">{invoices.map(i=>{const shot=shotsById.get(i.screenshot_id);const r=recs.find(r=>r.invoiceId===i.id);return <article key={i.id} data-invoice-id={i.id} className={'invoice-card '+(selected.includes(i.id)?'selected':'')} onDragOver={e=>{if(isFileDrop(e)||e.dataTransfer.types.includes('application/x-payment-id'))e.preventDefault();}} onDrop={e=>{if(isFileDrop(e)){drop(e,i.id);return;}const sid=e.dataTransfer.getData('application/x-payment-id');if(sid){e.preventDefault();e.stopPropagation();bind(i.id,Number(sid));}}}><div className="card-top"><label><input type="checkbox" checked={selected.includes(i.id)} onChange={()=>toggle(i.id)}/><span>{i.issue_date||'日期待核对'}</span></label><span className={'badge '+(ready(i)?'ok':'review')}>{ready(i)?'材料齐全':'待核对'}{i.exported_at?' · 已导出':''}{i.printed_at?' · 已打印':''}</span></div><div className="card-pictures"><Thumb type="invoice" record={i} onClick={()=>setDetail({type:'invoice',record:i})}/>{shot?<Thumb type="screenshot" record={shot} onClick={()=>setDetail({type:'screenshot',record:shot})}/>:<button className="pair-placeholder" disabled={busy} onClick={()=>setPairId(i.id)}>＋<small>关联付款截图<br/>也可拖到此卡片</small></button>}</div><div className="card-description"><h3 title={i.seller||i.invoice_type}>{i.seller||i.invoice_type||'待识别发票'}</h3><button type="button" className="text-button amount-button" aria-label="修改发票金额" title="修改发票金额" onClick={()=>setDetail({type:'invoice',record:i,focusAmount:true})}>{money(i.amount)}</button></div><div className="card-footer"><span className="muted">{i.invoice_type}{/\.ofd$/i.test(i.file_path)?' · 请补充 PDF':''}</span><button className="text-button" onClick={()=>setDetail({type:'invoice',record:i})}>核对</button><button className="text-button" disabled={busy} onClick={()=>shot?bind(i.id,null):setPairId(i.id)}>{shot?'解除关联':r?'查看推荐':'选择截图'}</button><button className="text-button danger" data-action="delete" disabled={busy} onClick={()=>requestDelete([i.id])}>删除</button></div></article>;})}</div>}</section>
 <aside className="payment-sidebar"><div className="section-heading"><h2>待关联付款截图 <span>{unpaired.length}</span></h2></div><p className="muted">看图识别，把截图拖到对应发票卡片。相同金额多笔时请核对商户和日期。</p><div className="payment-gallery">{unpaired.map(s=><div className="payment-tile" key={s.id} data-payment-id={s.id}><Thumb type="screenshot" record={s} draggable onClick={()=>setDetail({type:'screenshot',record:s})}/><button type="button" className="text-button amount-button" aria-label="修改付款金额" title="修改付款金额" onClick={()=>setDetail({type:'screenshot',record:s,focusAmount:true})}>{money(s.amount)}</button><span>{s.merchant||'商户待核对'}</span><small>{s.pay_date||'日期待核对'}{s.payment_state!=='ok'?' · 状态异常':''}</small></div>)}</div>{!unpaired.length&&<div className="empty small">暂无待关联截图</div>}<p className="hint">微信：先将图片保存到电脑后拖入，或复制图片后点击“粘贴截图”。PC 登录微信不会自动授予聊天读取权限。</p></aside></div>
 {!deletedView&&<div className="print-bar">
  <div className="print-overview">
   <strong>已选 {chosen.length} 张 · {money(chosen.reduce((total,invoice)=>total+Number(invoice.amount||0),0))}</strong>
   {!!chosen.length&&<small>{missingPayments
    ? missingPayments+' 张需补齐 PDF 或核对付款截图'
    : '已配齐发票和付款记录'}</small>}
  </div>
  <div className="actions output-actions">
   <button className="btn" onClick={()=>setShowHistory(true)}>打印记录</button>
   <select aria-label="付款截图排版" value={settings.wordPerPage} disabled={outputBusy} onChange={e=>changeLayout(e.target.value)}>
    <option value={2}>每页 2 张</option><option value={3}>每页 3 张</option><option value={4}>每页 4 张</option>
   </select>
   <button className="btn" disabled={!canPreview||outputBusy} onClick={()=>task(async()=>{
    setPreview(await window.api.previewWord({invoiceIds:chosenIds,perPage:settings.wordPerPage}));
   })}>预览付款排版</button>
   <select aria-label="打印模式" value={printMode} disabled={outputBusy} onChange={e=>setPrintMode(e.target.value)}>
    <option value="invoices">仅打印发票</option><option value="complete">发票＋付款记录</option>
   </select>
   <select aria-label="打印机" value={printer} disabled={outputBusy} onChange={e=>setPrinter(e.target.value)}>
    <option value="">选择打印机</option>{printers.map(p=><option key={p.name}>{p.name}</option>)}
   </select>
   <button className="btn" disabled={!chosen.length||missingPrint>0||!printer||outputBusy} onClick={print}>打印所选材料</button>
   <button className="btn primary" disabled={!canExport||outputBusy} onClick={exportPackage}>导出电子报销包</button>
  </div>
 </div>}
 {deleteIds.length>0&&<Modal title="删除发票" onClose={()=>{if(!busy)setDeleteIds([]);}}><p>将删除 {deleteIds.length} 张发票，可在“已删除”中恢复。</p><p className="muted">保留发票原件和打印历史，付款截图会解除关联并返回待关联区。不删除邮箱中的邮件，后续收取不会重复出现。</p><ul className="delete-summary">{all.invoices.filter(i=>deleteIds.includes(i.id)).map(i=><li key={i.id}>{i.issue_date||'日期待核对'} · {i.seller||i.invoice_type||'发票'} · {money(i.amount)}</li>)}</ul>{message&&<p className="error" role="alert">{message}</p>}<div className="actions"><button className="btn" disabled={busy} onClick={()=>setDeleteIds([])}>取消</button><button className="btn danger" disabled={busy} onClick={confirmDelete}>确认删除</button></div></Modal>}
 {detail&&<Detail {...detail} onClose={()=>setDetail(null)} onSave={load}/>}
 {pairInvoice&&<Modal title={'选择付款截图 · '+money(pairInvoice.amount)+' · '+(pairInvoice.seller||pairInvoice.invoice_type)} onClose={()=>setPairId(null)} wide><p className="muted">先显示金额、商户与日期更接近的截图；请核对图片后关联。</p><div className="pair-grid">{choices.map(s=>{const r=recs.find(r=>r.invoiceId===pairId&&r.screenshotId===s.id);return <div className="pair-choice" key={s.id}><Thumb type="screenshot" record={s} onClick={()=>setDetail({type:'screenshot',record:s})}/><b>{money(s.amount)} · {s.merchant||'商户待核对'}</b><small>{s.pay_date||'日期待核对'}</small>{r&&<p className={r.confident?'green':'amber'}>{r.label}：{r.reasons.join('、')}</p>}<button className="btn primary" disabled={busy} onClick={()=>bind(pairId,s.id)}>关联这张截图</button></div>;})}</div>{!choices.length&&<p className="empty">先导入实际付款截图。</p>}</Modal>}
 {exportedPackage&&<Modal title="电子报销包已导出" onClose={()=>setExportedPackage(null)}>
  <p className="break">{exportedPackage.filename}</p>
  <p className="muted break">{exportedPackage.directory}</p>
  <div className="actions">
   <button className="btn primary" onClick={()=>window.api.openDir(exportedPackage.directory).catch(error=>setMessage(error.message))}>打开导出文件夹</button>
   <button className="btn" onClick={()=>setExportedPackage(null)}>完成</button>
  </div>
 </Modal>}
 {preview&&<Modal title="付款记录 · A4 横向排版" onClose={()=>setPreview(null)} wide><WordPreview preview={preview}/></Modal>}
 {showHistory&&<Modal title="打印记录" onClose={()=>setShowHistory(false)} wide><p className="muted">“已提交”表示交给 Windows 打印队列，请以实际出纸为准。失败后只续打未成功提交的任务。</p>{batches.map(b=><div className="batch" key={b.id}><div className="section-heading"><b>{b.created_at} · {b.printer_name}</b><span>{b.status==='submitted'?'全部已提交':'尚未全部提交'}</span></div>{b.error&&<p className="error">{b.error}</p>}{b.jobs.map(j=><div className="job" key={j.id}><span>{j.seq+1}. {j.title}</span><span>{({pending:'待提交',submitting:'状态待确认',uncertain:'状态待确认',submitted:'已提交',failed:'失败'})[j.state]}</span>{['submitting','uncertain'].includes(j.state)&&<div><button className="btn sm" onClick={()=>task(()=>window.api.resolvePrint(j.id,true))}>队列中已有</button><button className="btn sm" onClick={()=>task(()=>window.api.resolvePrint(j.id,false))}>确认未提交</button></div>}</div>)}<div className="actions">{b.word_path&&<button className="btn" onClick={()=>window.api.openDir(b.word_path)}>打开付款 Word</button>}{b.status!=='submitted'&&<button className="btn primary" disabled={busy} onClick={()=>task(()=>window.api.retryPrint(b.id))}>续打未提交任务</button>}</div></div>)}{!batches.length&&<p className="empty">暂无打印记录</p>}</Modal>}
 </div>;
}
