"""Admin writes to an Owner/Driver applicant while reviewing their application (missing document, unclear photo, a question).
The message reaches the applicant as an in-app notification; it changes nothing on the application and needs no new table."""
from uuid import UUID
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session
from app.dependencies.database import get_db
from app.api.routers.review_api import admin, application, UTCJSONResponse
from app.models.hire_models import Notification

router = APIRouter(prefix='/api/v1', default_response_class=UTCJSONResponse)


class ApplicantMessage(BaseModel):
    model_config = ConfigDict(extra='forbid')
    message: str = Field(min_length=1, max_length=1000)


@router.post('/admin/role-requests/{role_id}/message', status_code=201, tags=['Admin review'])
def message_applicant(role_id: UUID, body: ApplicantMessage, request: Request, user=Depends(admin), db: Session = Depends(get_db)):
    row = application(db, role_id, user)
    text = body.message.strip()
    if not text:
        from app.core.errors import ApiError
        raise ApiError(422, 'MESSAGE_REQUIRED', 'Write a message first.')
    db.add(Notification(recipient_user_id=row.user_id, notification_type='ADMIN_ACTION', channel='IN_APP', status='QUEUED',
        title='Message about your ' + ('Owner' if row.role_code == 'OWNER' else 'Driver') + ' application', body=text,
        action_required=False, action_payload={'role_request_id': str(row.id), 'audience': 'APPLICANT'}, created_by=user.id, updated_by=user.id))
    db.commit()
    return {'sent': True}
