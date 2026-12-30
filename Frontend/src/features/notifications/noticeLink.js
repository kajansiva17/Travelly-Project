import {isRoadAlertNotice,noticeBookingId} from './notices'
import {withWorkspace,personalBookingPath} from '../../routes/workspaceRoutes.js'

// Where a notification leads (the bell list and the pop-up use the same answer). seeAll is the workspace's list page.
export function noticeLink(note,role,seeAll){
  if(isRoadAlertNotice(note))return note.trip_id&&role==='DRIVER'?'/driver/trips/'+note.trip_id+'/live':note.trip_id&&role==='OWNER'?'/owner/driving/trips/'+note.trip_id:null
  // An Admin notice about a departure (an Owner cannot run it) opens the Needs attention list where the Admin decides.
  if(role==='ADMIN'&&note.notification_type==='ADMIN_ACTION'&&note.action_payload?.scheduled_trip_id)return '/admin/services-routes?tab=attention'
  // A notice about one booking opens that booking, not the whole list.
  // A support chat opens that workspace's Support page (the Admin's is the inbox).
  if(note.action_payload?.support_ticket_id)return '/'+role.toLowerCase()+'/support'
  // The Passenger's own copy of a booking opens their Passenger booking page, even while they sit in the Owner or Driver workspace.
  if(role!=='ADMIN'&&note.action_payload?.audience==='PASSENGER'&&noticeBookingId(note))return personalBookingPath(role,noticeBookingId(note))
  if(role!=='ADMIN'&&noticeBookingId(note))return withWorkspace('/bookings/'+noticeBookingId(note),role)
  return seeAll
}
