import { t } from '../../i18n/language.js'
import {useEffect,useState} from 'react'
import {api} from '../../services/api'
import {Field,RateErrors} from '../owner/OwnerRates'
import AdminList from './AdminList'
import {fieldErrors,fieldErrorMap,firstFieldMessage} from '../../services/fieldErrors.js'

// Admin payment settings (Payments contract 03P, section B): provider, commission % and gateway fee % per service type.
const money=value=>Number(value||0).toLocaleString('en-LK',{minimumFractionDigits:0,maximumFractionDigits:2})
const asNumber=value=>{const n=Number(String(value).trim());return Number.isFinite(n)?n:0}

function Example({commission,fee}){
  const c=asNumber(commission),f=asNumber(fee),owner=1000-(1000*c/100)-(1000*f/100)
  return <p className="tk-line">{t('On LKR 1,000: Travelly {value0}, gateway {value1}, Owner {value2}',{value0:money(1000*c/100),value1:money(1000*f/100),value2:money(owner)})}</p>
}

// Long-distance only (03LC): the same 50,000 example for one service day and for two or more (empty second percentage = the first).
function LongExample({commission,multi,fee}){
  const f=asNumber(fee),line=(label,percent)=>{const c=asNumber(percent);return <p className="tk-line" key={label}>{t('On LKR 50,000, {value0}: Travelly {value1}, gateway {value2}, Owner {value3}',{value0:label,value1:money(50000*c/100),value2:money(50000*f/100),value3:money(50000-(50000*c/100)-(50000*f/100))})}</p>}
  return <>{line(t('1 service day'),commission)}{line(t('2 or more service days'),String(multi).trim()===''?commission:multi)}</>
}

// Which payment methods Owners of this service may offer (owner decision, 30 Dec 2026). Cash always stays on. Ticket starts with cash only.
const METHOD_NAMES={CASH:'Cash',BANK:'Bank transfer',ONLINE:'Online'}
function MethodsForm({row,onSaved,onConflict}){
  const [methods,setMethods]=useState(row.allowed_methods||['CASH']),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
  const [note,setNote]=useState('')
  const toggle=m=>{
    if(m==='CASH')return
    const on=!methods.includes(m)
    setMessage('');setNote(on?t('{value0} turned on. Press Save to keep it.',{value0:t(METHOD_NAMES[m])}):t('{value0} turned off. Press Save to keep it.',{value0:t(METHOD_NAMES[m])}))
    setMethods(list=>on?[...list,m]:list.filter(x=>x!==m))
  }
  async function save(){
    setBusy(true);setMessage('');setNote('')
    try{onSaved(await api(`/admin/service-types/${row.id}/payment-methods`,{method:'PATCH',body:JSON.stringify({expected_version:row.version,allowed_methods:['CASH','BANK','ONLINE'].filter(m=>methods.includes(m))})}));setNote(t('Payment methods saved.'))}
    catch(error){
      if(error.code==='VERSION_CONFLICT'){onConflict();return}
      if(error.code==='PAYMENT_PROVIDER_UNAVAILABLE')setMessage(t('Online payment needs a connected payment provider first.'))
      else setMessage(error.message||t('The settings could not be saved. Please try again.'))
    }finally{setBusy(false)}
  }
  return <div className="flow-wizard-form tk-pane"><p className="tk-line"><strong>{t('Payment methods Owners may offer')}</strong></p>
    <div className="pay-mode" role="group" aria-label={t('Payment methods Owners may offer')}>
      {['CASH','BANK','ONLINE'].map(m=><button key={m} type="button" role="checkbox" aria-checked={methods.includes(m)} className={'pay-mode-btn'+(methods.includes(m)?' is-on':'')} disabled={busy||m==='CASH'} onClick={()=>toggle(m)}>{t(METHOD_NAMES[m])}{' · '}{methods.includes(m)?t('On'):t('Off')}</button>)}</div>
    <p className="tk-line">{t('Cash is always allowed. Owners see only the methods you turn on here. A change applies to new payments only.')}</p>
    {message&&<p className="tk-line is-warn" role="alert">{message}</p>}
    {note&&!message&&<p className="tk-line" role="status">{note}</p>}
    <div className="flow-actions"><span/><button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={save}>{busy?t('Saving…'):t('Save payment methods')}</button></div></div>
}

function PaymentForm({row,onSaved,onConflict}){
  const longDistance=row.supports_multi_day_commission===true
  const [provider,setProvider]=useState(row.payment_provider),[commission,setCommission]=useState(row.commission_percent||''),[fee,setFee]=useState(row.gateway_fee_percent||''),[multi,setMulti]=useState(row.multi_day_commission_percent||'')
  const [busy,setBusy]=useState(false),[errors,setErrors]=useState({}),[message,setMessage]=useState('')
  const providers=row.available_providers?.length?row.available_providers:[row.payment_provider]
  async function save(event){
    event.preventDefault();setBusy(true);setErrors({});setMessage('')
    try{
      const saved=await api(`/admin/service-types/${row.id}/payment-settings`,{method:'PATCH',body:JSON.stringify({expected_version:row.version,payment_provider:provider,commission_percent:String(commission).trim(),gateway_fee_percent:String(fee).trim(),...(longDistance&&String(multi).trim()!==''?{multi_day_commission_percent:String(multi).trim()}:{})})})
      onSaved(saved)
    }catch(error){
      const fields=fieldErrors(error)
      if(error.code==='VERSION_CONFLICT'){onConflict();return}
      if(error.code==='PAYMENT_SETTINGS_INVALID'){const map=fieldErrorMap(error);setErrors(map.multi_day_commission_percent?map:{gateway_fee_percent:firstFieldMessage(error)||t('Commission and gateway fee together must not be more than 100%.')})}
      else if(error.code==='MULTI_DAY_COMMISSION_NOT_ALLOWED')setErrors({multi_day_commission_percent:firstFieldMessage(error)||error.message})
      else if(error.code==='PAYMENT_PROVIDER_UNAVAILABLE')setErrors({payment_provider:t('PayHere is not set up on the server yet.')})
      else if(error.code==='VALIDATION_ERROR'&&fields.length)setErrors(fieldErrorMap(error))
      else setMessage(error.message||t('The settings could not be saved. Please try again.'))
    }finally{setBusy(false)}
  }
  return <RateErrors.Provider value={errors}><form className="flow-wizard-form tk-pane" onSubmit={save} noValidate>
    <div className="tk-grid" style={{'--cols':longDistance?4:3}}>
      <Field label="Payment provider" help="Sandbox is a test payment with no real money. PayHere takes real card payments."><select name="payment_provider" value={provider} onChange={e=>setProvider(e.target.value)}>{providers.map(p=><option key={p} value={p}>{p==='PAYHERE'?'PayHere':t('Sandbox')}</option>)}</select></Field>
      <Field label={longDistance?'Commission (%), 1 service day':'Commission (%)'} help="Travelly's income from each booking."><input required name="commission_percent" type="number" min="0" max="100" step="0.01" inputMode="decimal" value={commission} onChange={e=>setCommission(e.target.value)}/></Field>
      {longDistance&&<Field label="Commission (%), 2 or more service days" optional help="Optional. Leave empty to use the same percentage as for 1 service day. A service day is a 24-hour block counted from the pickup time."><input name="multi_day_commission_percent" type="number" min="0" max="100" step="0.01" inputMode="decimal" value={multi} onChange={e=>setMulti(e.target.value)}/></Field>}
      <Field label="Gateway fee (%)" help="Taken from the Owner's share. It is never Travelly income. For PayHere use its plan rate, for example 3.30."><input required name="gateway_fee_percent" type="number" min="0" max="100" step="0.01" inputMode="decimal" value={fee} onChange={e=>setFee(e.target.value)}/></Field>
    </div>
    {longDistance?<LongExample commission={commission} multi={multi} fee={fee}/>:<Example commission={commission} fee={fee}/>}
    <p className="tk-line">{t('The gateway fee comes out of the Owner’s share and is never Travelly income. Travelly earns only the commission. A change applies to new payments only.')}</p>
    {message&&<p className="tk-line is-warn" role="alert">{message}</p>}
    <div className="flow-actions"><span/><button type="submit" className="ui-button ui-button-primary" disabled={busy}>{busy?t('Saving…'):t('Save payment settings')}</button></div>
  </form></RateErrors.Provider>
}

export default function AdminPaymentSettings({base}){
  const [items,setItems]=useState(null),[error,setError]=useState(null),[notice,setNotice]=useState('')
  const load=()=>api('/admin/payment-settings').then(result=>setItems(result.items||[])).catch(setError)
  useEffect(()=>{load()},[])
  const saved=row=>{setItems(list=>(list||[]).map(item=>item.id===row.id?{...item,...row}:item));setNotice(t('Payment settings saved.'))}
  const conflict=()=>{setNotice(t('Changed by someone else — the list was reloaded. Check the values and save again.'));load()}
  return <AdminList {...base} title={t('Payment settings')} error={error||base.error} notice={notice} items={items} empty={t('No services found.')}
    row={item=>({key:item.id,title:item.name,meta:`${(item.allowed_methods||[]).map(m=>t(METHOD_NAMES[m])).join(' + ')} · ${item.payment_provider==='PAYHERE'?'PayHere':t('Sandbox')} · ${t('Commission')} ${item.commission_percent}%${item.supports_multi_day_commission&&item.multi_day_commission_percent!=null?` (${t('2 or more service days')}: ${item.multi_day_commission_percent}%)`:''} · ${t('Gateway fee')} ${item.gateway_fee_percent}%`,status:item.is_active?t('ACTIVE'):t('INACTIVE'),tone:item.is_active?'success':'muted'})}
    detailTitle={item=>item.name} detailLabel="Edit"
    detail={item=><><MethodsForm key={`m-${item.id}`} row={item} onSaved={saved} onConflict={conflict}/><PaymentForm key={`${item.id}-${item.version}`} row={item} onSaved={saved} onConflict={conflict}/></>}/>
}
