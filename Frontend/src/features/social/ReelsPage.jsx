import { t } from '../../i18n/language.js'
import {useCallback,useEffect,useRef,useState} from 'react'
import {useParams} from 'react-router-dom'
import {Link,useNavigate} from '../passenger/travelRouter'
import {FavouriteHeart} from '../favourites/favourites.jsx'
import {startFavouriteHire} from '../passenger/PassengerBookingFlow'
import {api} from '../../services/api'
import {Header,Icon} from '../../components/components'
import Chip from '../../components/ui/Chip'
import EmptyState from '../../components/ui/EmptyState'
import {fieldErrorText} from '../../services/fieldErrors.js'
import {useFeed} from './socialHooks'
import {TABS,ratingOf,replaceItem,sharePath,viewsOf,withFollow} from './socialModel'
import {src} from './mediaSrc'
import {CommentsPanel,EditPanel,MenuPanel,RemovePanel,ReportPanel} from './ReelPanels'
import {PhoneBottom,PhoneSearch,PhoneTop,ShareSheet} from './ReelsPhone'

/* Travel Reels viewing page (contract 03SO, Screens): a vertical full-height player. Only the visible reel plays (it autoplays muted,
   tap for sound) and only the next one is preloaded. Swipe, wheel or arrow keys move to the next reel; a view is counted once
   per reel per visit when playback starts. Side buttons: like, comments, save, share, the author (follow) and ⋯. */
const onPhone=()=>typeof window!=='undefined'&&Boolean(window.matchMedia?.('(max-width: 767px)').matches)
const stars=n=>'★'.repeat(n)+'☆'.repeat(5-n)

function Media({post,muted,onSound,onPlaying,onDouble}){
  const video=useRef(null),manualPause=useRef(false),tapTimer=useRef(null)
  const [paused,setPaused]=useState(false),[burst,setBurst]=useState(null)
  useEffect(()=>()=>clearTimeout(tapTimer.current),[post.id])
  // One tap pauses or plays a reel; two quick taps toggle the like (a heart pops where you tapped).
  const tap=(e,single)=>{
    const box=e.currentTarget.getBoundingClientRect(),at={x:e.clientX-box.left,y:e.clientY-box.top}
    if(tapTimer.current){clearTimeout(tapTimer.current);tapTimer.current=null;if(!post.liked_by_me)setBurst({...at,key:Date.now()});onDouble?.();return}
    tapTimer.current=setTimeout(()=>{tapTimer.current=null;single?.()},260)
  }
  const heart=burst&&<span key={burst.key} className="rl-burst" style={{left:burst.x,top:burst.y}} onAnimationEnd={()=>setBurst(null)} aria-hidden="true"><Icon name="heart" size={96}/></span>
  useEffect(()=>{const v=video.current;if(v){v.muted=muted}},[muted,post.id])
  useEffect(()=>{
    const v=video.current;if(!v)return undefined
    manualPause.current=false;setPaused(false)
    const sync=()=>{if(document.hidden)v.pause();else if(!manualPause.current)v.play?.().catch(()=>{})}
    document.addEventListener('visibilitychange',sync);v.play?.().catch(()=>{})
    return()=>document.removeEventListener('visibilitychange',sync)
  },[post.id])
  const toggle=()=>{const v=video.current;if(!v)return;if(v.paused){manualPause.current=false;v.play?.().catch(()=>{})}else{manualPause.current=true;v.pause()}}
  if(post.post_type==='REEL')return <div className="rl-media">
    <video ref={video} key={post.id} src={src(post.media_url)} poster={src(post.thumbnail_url)||undefined} autoPlay muted loop playsInline preload="auto"
      onPlaying={()=>{setPaused(false);onPlaying()}} onPause={()=>{if(!document.hidden)setPaused(true)}}/>
    <button type="button" className="rl-media-toggle" onClick={e=>tap(e,toggle)} aria-label={paused?t('Play reel'):t('Pause reel')} aria-pressed={paused}>
      <span className={'rl-play-state'+(paused?' is-paused':'')}><Icon name={paused?'play':'pause'} size={38}/></span>
    </button>
    <button type="button" className="rl-sound" onClick={onSound} aria-label={muted?t('Turn sound on'):t('Mute reel')} title={muted?t('Turn sound on'):t('Mute reel')}><Icon name={muted?'mute':'volume'} size={20}/></button>
    {heart}
  </div>
  if(post.media_url)return <div className="rl-media" onClick={e=>tap(e)}><img src={src(post.media_url)} alt={post.caption||t('Photo')}/>{heart}</div>
  return <div className="rl-media rl-text" onClick={e=>tap(e)}>{heart}</div>
}

function Overlay({post,onTag}){
  const navigate=useNavigate(),car=post.linked_vehicle,profile=`/social/users/${encodeURIComponent(post.author?.reference||'')}`
  const hire=()=>{startFavouriteHire({id:car.id,label:car.name});navigate('/travel/book/service',{state:{resume:true}})}
  return <div className="rl-overlay">
    {post.post_type==='REVIEW'&&<p className="rl-stars" role="img" aria-label={t('{value0} out of 5 stars',{value0:ratingOf(post)})}>{stars(ratingOf(post))}</p>}
    <div className="rl-author"><Link className="rl-person" to={profile} title={t('Open profile')}>{post.author?.profile_image_url?<img src={src(post.author.profile_image_url)} alt=""/>:<span className="rl-face"><Icon name="user" size={16}/></span>}<b>{post.author?.name}</b></Link>{post.location_name&&<span><Icon name="pin" size={13}/>{post.location_name}</span>}</div>
    {car&&<div className="rl-vehicle"><Link to={profile} className="rl-car"><Icon name="car" size={16}/>{car.name}</Link>{!post.is_mine&&car.hireable&&<><FavouriteHeart vehicleId={car.id} className="rl-heart"/><button type="button" className="rl-hire" onClick={hire}>{t('Hire this vehicle')}</button></>}</div>}
    {post.caption&&<p className="rl-caption">{post.caption}</p>}
    {(post.hashtags||[]).length>0&&<div className="rl-tags">{post.hashtags.map(tag=><button type="button" key={tag} onClick={()=>onTag(tag)}>#{tag}</button>)}</div>}
    {post.post_type==='REEL'&&<p className="rl-views">{t('{value0} views',{value0:viewsOf(post)})}</p>}
  </div>
}

function Rail({post,busy,full,onFull,onLike,onSave,onComments,onShare,onFollow,onMenu}){
  const btn=(icon,label,count,on,active)=><button type="button" className={'rl-btn'+(active?' is-on':'')} aria-pressed={active===undefined?undefined:active} aria-label={label} title={label} disabled={busy} onClick={on}><Icon name={icon} size={26}/>{count!=null&&<span>{count}</span>}</button>
  return <div className="rl-rail" role="group" aria-label={t('Reel actions')}>
    {btn('heart',t('Like'),post.like_count,onLike,post.liked_by_me)}
    {btn('chat',t('Comments'),post.comment_count,onComments)}
    {btn('bookmark',t('Save'),null,onSave,post.saved_by_me)}
    {btn('share',t('Share'),post.share_count,onShare)}
    {!post.is_mine&&post.author?.reference&&<button type="button" className={'rl-btn rl-follow'+(post.following_author?' is-on':'')} aria-pressed={Boolean(post.following_author)} aria-label={post.following_author?t('Following'):t('Follow')} title={post.following_author?t('Following'):t('Follow')} disabled={busy} onClick={onFollow}><Icon name="user" size={26}/></button>}
    {btn(full?'shrink':'expand',full?t('Exit full screen'):t('Full screen'),null,onFull)}
    {btn('more',t('More'),null,onMenu)}
  </div>
}

export default function ReelsPage(){
  const {postId}=useParams(),[tab,setTab]=useState(''),[hashtag,setHashtag]=useState(''),[index,setIndex]=useState(0)
  const [panel,setPanel]=useState(null),[muted,setMuted]=useState(true),[busy,setBusy]=useState(false),[note,setNote]=useState({text:'',warn:false})
  // In the phone app the MainActivity reports the volume-up key: pressing it turns the reel's sound on.
  useEffect(()=>{const on=()=>setMuted(false);window.addEventListener('travellyVolumeUp',on);return()=>window.removeEventListener('travellyVolumeUp',on)},[])
  const phone=true,[searching,setSearching]=useState(false),[shareUrl,setShareUrl]=useState('')
  const feed=useFeed({tab,hashtag,enabled:true})
  const [single,setSingle]=useState({post:null,error:'',loaded:false})
  const stage=useRef(null),[full,setFull]=useState(false)
  useEffect(()=>{const sync=()=>setFull(document.fullscreenElement===stage.current);document.addEventListener('fullscreenchange',sync);return()=>document.removeEventListener('fullscreenchange',sync)},[])
  const toggleFull=()=>{try{if(document.fullscreenElement)document.exitFullscreen();else stage.current?.requestFullscreen?.()}catch{/* full screen can be refused */}}
  const viewed=useRef(new Set()),lastMove=useRef(0),touchY=useRef(null)
  useEffect(()=>{
    if(!postId)return undefined
    let alive=true;setSingle({post:null,error:'',loaded:false})
    api(`/social/posts/${encodeURIComponent(postId)}`,{cache:'no-store'}).then(post=>alive&&setSingle({post,error:'',loaded:true})).catch(e=>alive&&setSingle({post:null,error:fieldErrorText(e),loaded:true}))
    return()=>{alive=false}
  },[postId])
  // A reel opened from a link or the dashboard card comes first; the rest of the feed follows it, so swiping works at once.
  const solo=Boolean(postId)&&!tab&&!hashtag
  const items=solo?(single.post?[single.post,...feed.items.filter(item=>item.id!==single.post.id)]:[]):feed.items
  const loading=solo?!single.loaded:feed.loading&&!feed.items.length,error=solo?single.error:feed.error
  const post=items[Math.min(index,Math.max(0,items.length-1))],next=items[index+1]
  useEffect(()=>{setIndex(0);setPanel(null)},[tab,hashtag])
  // Read ahead: when the last two reels are near, ask for the next page. An empty Following page keeps reading until something shows.
  useEffect(()=>{if(feed.hasMore&&!feed.loading&&(items.length-index<=2))feed.more()},[index,items.length,feed.hasMore,feed.loading])
  const patch=useCallback(next=>{if(postId)setSingle(s=>({...s,post:s.post&&replaceItem([s.post],next)[0]}));feed.setItems(list=>replaceItem(list,next))},[postId,feed.setItems])
  const say=(text,warn=false)=>setNote({text,warn})
  useEffect(()=>{if(!note.text)return undefined;const id=setTimeout(()=>setNote({text:'',warn:false}),4000);return()=>clearTimeout(id)},[note])

  const go=useCallback(delta=>{
    const now=Date.now();if(now-lastMove.current<450)return;lastMove.current=now
    setIndex(i=>Math.max(0,Math.min(items.length-1,i+delta)));setPanel(null)
  },[items.length])
  useEffect(()=>{
    const key=e=>{
      if(['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)||panel)return
      if(e.key==='ArrowDown'||e.key==='PageDown'){e.preventDefault();go(1)}
      else if(e.key==='ArrowUp'||e.key==='PageUp'){e.preventDefault();go(-1)}
      else if(e.key==='f'||e.key==='F'){toggleFull()}
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  },[go,panel])
  useEffect(()=>{viewed.current.clear()},[])

  const countView=()=>{
    if(!post||viewed.current.has(post.id))return
    viewed.current.add(post.id)
    api(`/social/posts/${post.id}/views`,{method:'POST',body:JSON.stringify({})}).then(r=>{if(r&&typeof r.view_count==='number')patch({id:post.id,view_count:r.view_count})}).catch(()=>{})
  }
  async function act(fn){if(busy)return;setBusy(true);try{await fn()}catch(e){say(fieldErrorText(e),true)}finally{setBusy(false)}}
  const like=()=>act(async()=>{const r=await api(`/social/posts/${post.id}/like`,{method:'POST',body:JSON.stringify({active:!post.liked_by_me})});patch({id:post.id,liked_by_me:r.active,like_count:r.like_count})})
  const save=()=>act(async()=>{const r=await api(`/social/posts/${post.id}/save`,{method:'POST',body:JSON.stringify({active:!post.saved_by_me})});patch({id:post.id,saved_by_me:r.active});say(r.active?t('Saved'):t('Removed from saved'))})
  const follow=()=>act(async()=>{const active=!post.following_author;const r=await api(`/social/users/${encodeURIComponent(post.author.reference)}/follow`,{method:'POST',body:JSON.stringify({active})});const on=typeof r?.active==='boolean'?r.active:active
    if(postId)patch({id:post.id,following_author:on});feed.setItems(list=>withFollow(list,post.author.reference,on))})
  const share=()=>act(async()=>{
    const r=await api(`/social/posts/${post.id}/share`,{method:'POST',body:JSON.stringify({})});patch({id:post.id,share_count:r.share_count})
    const url=sharePath(window.location.origin,r.share_path)
    if(navigator.share){try{await navigator.share({title:post.caption||t('Travel Reels'),url})}catch(e){if(e?.name!=='AbortError')throw e}}
    else{try{await navigator.clipboard.writeText(url);say(t('Link copied'))}catch{say(url)}}
  })
  // Phone: the Share button opens a sheet (WhatsApp, Facebook, Telegram, X, SMS, e-mail, copy link, the phone's own share sheet).
  const shareSheet=()=>act(async()=>{
    const r=await api(`/social/posts/${post.id}/share`,{method:'POST',body:JSON.stringify({})});patch({id:post.id,share_count:r.share_count})
    setShareUrl(sharePath(window.location.origin,r.share_path));setPanel('share')
  })
  async function conflict(){try{patch(await api(`/social/posts/${post.id}`,{cache:'no-store'}))}catch{/* the message is already shown */}}

  const tabs=<div className="rl-top" role="tablist" aria-label={t('Travel Reels')}>
    {postId?<Link className="ui-button ui-button-secondary" to="/reels">{t('More reels')}</Link>
      :TABS.map(([code,name])=><Chip key={code} tone="info" role="tab" aria-selected={tab===code} selected={tab===code} onClick={()=>setTab(code)}>{t(name)}</Chip>)}
    <Link className="ui-button ui-button-primary rl-post" to="/social/post"><Icon name="plus" size={16}/>{t('Post')}</Link>
    {hashtag&&<Chip tone="info" selected onClick={()=>setHashtag('')} aria-label={t('Clear #{value0}',{value0:hashtag})}>#{hashtag} ✕</Chip>}
  </div>
  let body
  if(loading)body=<p className="rl-state" role="status">{t('Loading…')}</p>
  else if(error&&!items.length)body=<EmptyState icon="video" title={error} action={<button type="button" className="ui-button ui-button-secondary" onClick={()=>postId?window.location.reload():feed.reload()}>{t('Try again')}</button>}>{t('Please try again.')}</EmptyState>
  else if(!post)body=<EmptyState icon="video" title={t(tab==='FOLLOWING'?'Nothing from people you follow yet.':'Nothing to watch yet.')}>{hashtag?t('Nothing has this tag yet.'):t('New posts will show here.')}</EmptyState>
  else body=<div className={'rl-wrap'+(panel?' has-panel':'')}>
    <div className="rl-frame" key={post.id}>
      <Media post={post} muted={muted} onSound={()=>setMuted(m=>!m)} onPlaying={countView} onDouble={like}/>
      <Overlay post={post} onTag={setHashtag}/>
    </div>
    <Rail post={post} busy={busy} full={full} onFull={toggleFull} onLike={like} onSave={save} onComments={()=>setPanel('comments')} onShare={phone?shareSheet:share} onFollow={follow} onMenu={()=>setPanel('menu')}/>
    {items.length>1&&<div className="rl-nav"><button type="button" className="rl-x is-prev" aria-label={t('Previous reel')} disabled={index<=0} onClick={()=>go(-1)}><Icon name="chevron" size={22}/></button><button type="button" className="rl-x is-next" aria-label={t('Next reel')} disabled={index>=items.length-1&&!feed.hasMore} onClick={()=>go(1)}><Icon name="chevron" size={22}/></button></div>}
    {panel==='comments'&&<CommentsPanel post={post} onClose={()=>setPanel(null)} onCount={n=>typeof n==='number'&&n!==post.comment_count&&patch({id:post.id,comment_count:n})}/>}
    {panel==='share'&&<ShareSheet post={post} url={shareUrl} onClose={()=>setPanel(null)} onNote={say}/>}
    {panel&&phone&&<button type="button" className="rl-tt-backdrop" aria-label={t('Close')} onClick={()=>setPanel(null)}/>}
    {panel==='menu'&&<MenuPanel post={post} onClose={()=>setPanel(null)} onChoose={setPanel}/>}
    {panel==='report'&&<ReportPanel post={post} onClose={()=>setPanel(null)}/>}
    {panel==='edit'&&<EditPanel post={post} onClose={()=>setPanel(null)} onSaved={saved=>{patch(saved);setPanel(null);say(t('Saved'))}} onConflict={conflict}/>}
    {panel==='remove'&&<RemovePanel post={post} onClose={()=>setPanel(null)} onRemoved={()=>{setPanel(null);if(postId)setSingle({post:null,error:'',loaded:true});feed.setItems(list=>list.filter(item=>item.id!==post.id))}}/>}
    {next?.post_type==='REEL'&&<video className="rl-preload" src={src(next.media_url)} preload="auto" muted tabIndex={-1} aria-hidden="true"/>}
    {next&&next.post_type!=='REEL'&&next.media_url&&<img className="rl-preload" src={src(next.media_url)} alt="" aria-hidden="true"/>}
  </div>
  if(phone)return <main className="rl-page rl-tt" id="main">
    <PhoneTop tab={tab} onTab={setTab} onSearch={()=>setSearching(true)} hashtag={hashtag} onClearTag={()=>setHashtag('')} single={Boolean(postId)}/>
    <div className="rl-stage" ref={stage} onWheel={e=>{if(panel||Math.abs(e.deltaY)<20)return;go(e.deltaY>0?1:-1)}} onTouchStart={e=>{touchY.current=e.touches[0].clientY}} onTouchEnd={e=>{if(touchY.current==null||panel)return;const dy=touchY.current-e.changedTouches[0].clientY;touchY.current=null;if(Math.abs(dy)>50)go(dy>0?1:-1)}}>
      {body}
      {note.text&&<p className={'rl-note'+(note.warn?' is-warn':'')} role="status">{note.text}</p>}
    </div>
    <PhoneBottom author={post?.author?.reference||''}/>
    {searching&&<PhoneSearch onClose={()=>setSearching(false)}/>}
  </main>
  return <><Header/><main className="rl-page" id="main">
    {tabs}
    <div className="rl-stage" ref={stage} onWheel={e=>{if(panel||Math.abs(e.deltaY)<20)return;go(e.deltaY>0?1:-1)}}
      onTouchStart={e=>{touchY.current=e.touches[0].clientY}} onTouchEnd={e=>{if(touchY.current==null||panel)return;const dy=touchY.current-e.changedTouches[0].clientY;touchY.current=null;if(Math.abs(dy)>50)go(dy>0?1:-1)}}>
      {body}
      {note.text&&<p className={'rl-note'+(note.warn?' is-warn':'')} role="status">{note.text}</p>}
    </div>
  </main></>
}
