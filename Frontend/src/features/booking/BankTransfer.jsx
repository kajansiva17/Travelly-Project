import { t } from '../../i18n/language.js'
import {useEffect,useState} from 'react'
import {api} from '../../services/api'
import {ErrorNotice} from '../../components/components'
import {newKey} from '../passenger/TicketPayment'
import {correctAmount} from '../../services/fieldErrors.js'

// Bank transfer straight to the Owner (owner decision, 30 Dec 2026).
// Passenger: sees the Owner's bank details, sends the money, uploads the bank reference and a receipt photo.
// Owner (or Admin): checks the bank statement, then confirms the money arrived or says it did not. Everyone involved can open the receipt.
const money=(currency,amount)=>`${currency||'LKR'} ${amount}`
const MAX_RECEIPT=8*1024*1024

function CopyButton({value,label}){
  const [done,setDone]=useState(false)
  async function copy(){try{await navigator.clipboard.writeText(String(value));setDone(true);setTimeout(()=>setDone(false),1500)}catch{setDone(false)}}
  return <button type="button" className="ui-button ui-button-secondary" onClick={copy} aria-label={t('Copy {value0}',{value0:label})}>{done?t('Copied'):t('Copy')}</button>
}

export function BankDetailsCard({bank}){
  if(!bank)return null
  const rows=[[t('Bank'),bank.bank_name],[t('Branch'),bank.branch],[t('Account name'),bank.account_name],[t('Account number'),bank.account_number]].filter(([,v])=>v)
  return <div className="bank-card" role="group" aria-label={t('Bank details')}>
    {rows.map(([label,value])=><div className="bank-row" key={label}><span className="bank-label">{label}</span><strong className="bank-value">{value}</strong>{(label===t('Account number')||label===t('Account name'))&&<CopyButton value={value} label={label}/>}</div>)}
  </div>
}

// The receipt is private: it is fetched with the sign-in token and shown only after the person asks for it.
export function ReceiptView({paymentId}){
  const [state,setState]=useState({open:false,url:null,error:null,busy:false})
  useEffect(()=>()=>{if(state.url)URL.revokeObjectURL(state.url)},[state.url])
  async function open(){
    setState(s=>({...s,busy:true,error:null}))
    try{const file=await api(`/payments/${paymentId}/receipt`,{binary:true});setState({open:true,url:URL.createObjectURL(file),error:null,busy:false})}
    catch(error){setState({open:false,url:null,error,busy:false})}
  }
  if(!state.open)return <div><button type="button" className="ui-button ui-button-secondary" disabled={state.busy} onClick={open}>{state.busy?t('Please wait…'):t('View receipt')}</button><ErrorNotice error={state.error}/></div>
  return <div className="bank-receipt"><img src={state.url} alt={t('Bank transfer receipt')} style={{maxWidth:'100%',borderRadius:8}}/>
    <div className="tk-bar"><button type="button" className="ui-button ui-button-secondary" onClick={()=>setState({open:false,url:null,error:null,busy:false})}>{t('Close receipt')}</button></div></div>
}

function errorText(error){
  const code=error.code
  if(error instanceof TypeError||code==='API_TIMEOUT')return t('We could not reach Travelly. Please try again.')
  if(code==='BANK_NOT_ACCEPTED')return t('Bank transfer is not accepted for this vehicle.')
  if(code==='PAYMENT_NOT_DUE')return t('Payment opens when the trip is completed.')
  if(code==='PAYMENT_AMOUNT_MISMATCH')return t('The amount changed. It is now {value0}.',{value0:correctAmount(error)})
  if(code==='PAYMENT_IN_PROGRESS'||code==='BOOKING_ALREADY_PAID')return t('A payment for this booking is already waiting or paid.')
  if(code==='INVALID_PHOTO')return t('The receipt photo could not be read. Choose a clear JPG or PNG photo.')
  if(code==='PHOTO_TOO_LARGE')return t('The photo is larger than 8 MB. Choose a smaller one.')
  return error.message||t('The receipt could not be sent. Please try again.')
}

// Passenger: send the receipt.
export function BankPay({summary,onDone}){
  const [reference,setReference]=useState(''),[file,setFile]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(null),[key]=useState(newKey)
  const amount=money(summary.currency,summary.amount_due)
  async function send(event){
    event.preventDefault();setMessage(null)
    if(reference.trim().length<4){setMessage(t('Enter the bank reference (at least 4 characters).'));return}
    if(!file){setMessage(t('Choose the photo of your bank receipt.'));return}
    if(!file.type.startsWith('image/')){setMessage(t('The receipt must be a photo (JPG or PNG). Take a screenshot of your bank app if you have no photo.'));return}
    if(file.size>MAX_RECEIPT){setMessage(t('The photo is larger than 8 MB. Choose a smaller one.'));return}
    const body=new FormData()
    body.set('amount',String(summary.amount_due));body.set('currency',summary.currency||'LKR');body.set('bank_reference',reference.trim());body.set('idempotency_key',key);body.set('receipt',file)
    setBusy(true)
    try{await api(`/bookings/${summary.booking_id}/bank-transfer`,{method:'POST',body,timeoutMs:60_000});await onDone()}
    catch(error){setMessage(errorText(error));onDone().catch(()=>{})}
    finally{setBusy(false)}
  }
  return <form className="tk-pay" onSubmit={send} noValidate>
    <p className="tk-line"><strong>{t('Send {value0} to this bank account',{value0:amount})}</strong></p>
    <BankDetailsCard bank={summary.bank_details}/>
    <p className="tk-line">{t('This is the Owner’s own account. Travelly does not receive this money. After sending, add the bank reference and a photo of the receipt.')}</p>
    <label className="tk-line">{t('Bank reference')}<input name="bank_reference" value={reference} maxLength={60} onChange={e=>setReference(e.target.value)} autoComplete="off"/></label>
    <label className="tk-line">{t('Receipt photo')}<input name="receipt" type="file" accept="image/*" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
    {message&&<p className="tk-line is-warn" role="alert">{message}</p>}
    <div className="tk-bar"><button type="submit" className="ui-button ui-button-primary" disabled={busy}>{busy?t('Sending…'):t('I have sent the money')}</button></div>
  </form>
}

// Owner or Admin: answer a transfer that is waiting (or, for an Admin, one the Owner said did not arrive).
export function BankConfirm({summary,onDone,admin=false}){
  const bank=summary.bank,[ask,setAsk]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(null)
  if(!bank)return null
  const amount=money(summary.currency,summary.amount_due||summary.latest_payment?.amount)
  async function answer(received){
    setBusy(true);setMessage(null)
    try{await api(`/payments/${bank.payment_id}/bank-decision`,{method:'POST',body:JSON.stringify({received})});setAsk(null);await onDone()}
    catch(error){setMessage(error.status===404?t('Only the Owner of this vehicle can answer this.'):errorText(error));onDone().catch(()=>{})}
    finally{setBusy(false)}
  }
  return <div className="tk-pay">
    <p className="tk-line"><strong>{t('Bank reference')}:</strong> {bank.bank_reference}</p>
    {bank.has_receipt&&<ReceiptView paymentId={bank.payment_id}/>}
    {message&&<p className="tk-line is-warn" role="alert">{message}</p>}
    {ask===null&&<div className="tk-bar">
      <button type="button" className="ui-button ui-button-primary" onClick={()=>setAsk(true)}>{t('Money received')}</button>
      {!admin&&<button type="button" className="ui-button ui-button-secondary" onClick={()=>setAsk(false)}>{t('Not received')}</button>}</div>}
    {ask!==null&&<div className="tk-hold"><p className="tk-line"><strong>{ask?t('Confirm that {value0} reached your bank account.',{value0:amount}):t('Confirm that you did NOT receive {value0}.',{value0:amount})}</strong> {t('Check your bank statement first. Only confirm if this is true.')}</p>
      <div className="tk-bar"><button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={()=>answer(ask)}>{busy?t('Please wait…'):t('Yes, confirm')}</button>
        <button type="button" className="ui-button ui-button-secondary" disabled={busy} onClick={()=>setAsk(null)}>{t('Not yet')}</button></div></div>}
  </div>
}
