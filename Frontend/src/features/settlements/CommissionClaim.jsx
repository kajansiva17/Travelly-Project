import { t } from '../../i18n/language.js'
import {useEffect,useState} from 'react'
import {api} from '../../services/api'
import {Field} from '../owner/OwnerRates'
import Chip from '../../components/ui/Chip'
import {money} from '../passenger/TicketCancel'
import {formatDateTime} from '../../i18n/dateTime.js'
import {BankDetailsCard} from '../booking/BankTransfer'

/* Owner: "I paid the commission". The Owner picks the cash payments they paid commission for and types the bank reference
   (POST /owners/me/commission-claims). Nothing is settled here: the Admin checks the bank and confirms, and only then does the
   commission stop being due. */
export default function CommissionClaim(){
  const [data,setData]=useState(null),[selected,setSelected]=useState(new Set()),[reference,setReference]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
  const load=()=>api('/owners/me/settlements',{cache:'no-store'}).then(setData).catch(()=>setData({commission_due:[]}))
  useEffect(()=>{load()},[])
  const rows=data?.commission_due||[]
  if(!rows.length&&!message)return null
  const cur=data?.currency||'LKR'
  const owed=rows.reduce((sum,r)=>sum+Number(r.commission_amount||0),0)
  const chosen=rows.filter(r=>selected.has(r.id)),total=chosen.reduce((sum,r)=>sum+Number(r.commission_amount||0),0)
  const toggle=id=>setSelected(c=>{const n=new Set(c);n.has(id)?n.delete(id):n.add(id);return n})
  const toggleAll=()=>setSelected(c=>c.size===rows.length?new Set():new Set(rows.map(r=>r.id)))
  async function send(){
    setBusy(true);setError('');setMessage('')
    try{
      await api('/owners/me/commission-claims',{method:'POST',body:JSON.stringify({payment_ids:[...selected].sort(),reference:reference.trim()})})
      setSelected(new Set());setReference('');setMessage(t('Sent. Travelly will confirm when the money arrives.'));load()
    }catch(e){setError(e instanceof TypeError||e.code==='API_TIMEOUT'?t('We could not reach Travelly. Please try again.'):(e.message||t('The change could not be saved. Please try again.')))}
    finally{setBusy(false)}
  }
  return <div className="tk-pane">
    <h4 className="rp-h">{t('I paid my commission')}</h4>
    <p className="tk-line">{t('Pay Travelly by bank transfer, then tell us the bank reference. Travelly checks the money arrived and confirms.')}</p>
    {data?.admin_bank&&rows.length>0&&<><p className="tk-line"><strong>{t('Commission you owe: {value0}',{value0:money(cur,owed)})}</strong></p>
      <p className="tk-line">{t('Send the commission to this Travelly bank account:')}</p>
      <BankDetailsCard bank={data.admin_bank}/></>}
    {message&&<p className="tk-line" role="status">{message}</p>}
    {error&&<p className="tk-line is-warn" role="alert">{error}</p>}
    <div className="tk-rows">{rows.map(r=><article className="tk-row" key={r.id}>
      <label className="ap-check"><input type="checkbox" checked={selected.has(r.id)} onChange={()=>toggle(r.id)} aria-label={t('Select {value0}',{value0:r.booking_reference||r.payment_reference})}/></label>
      <div className="tk-row-main"><strong>{r.booking_reference||r.payment_reference} · {t('Commission')} {money(cur,r.commission_amount)}</strong>
        {r.commission_claim_reference&&<span>{t('You told Travelly')}: {r.commission_claim_reference} · {formatDateTime(r.commission_claimed_at)}</span>}</div>
      <div className="tk-row-actions">{r.commission_claim_reference&&<Chip tone="info">{t('Waiting for Travelly to confirm')}</Chip>}</div></article>)}</div>
    {rows.length>0&&<div className="tk-bar ap-record">
      <button type="button" className="ui-button ui-button-secondary" onClick={toggleAll}>{selected.size===rows.length?t('Clear selection'):t('Select all')}</button>
      <div className="ap-reference"><Field label="Bank reference" help="The reference of the bank transfer you made to Travelly."><input name="commission_reference" maxLength="120" value={reference} onChange={e=>setReference(e.target.value)}/></Field></div>
      <button type="button" className="ui-button ui-button-primary" disabled={busy||!selected.size||!reference.trim()} onClick={send}>{busy?t('Please wait…'):t('I paid')}{selected.size?` · ${money(cur,total)}`:''}</button></div>}
  </div>
}
