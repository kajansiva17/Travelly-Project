"""Phone push tokens for the mobile app. The app registers its token after sign-in and removes it on sign-out.
One token belongs to one person at a time: if another person signs in on the same phone the token moves to them.
Nothing is sent from here; sending (Firebase) is a later step."""
from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.api.routers.api import current
from app.dependencies.database import get_db
from app.models.device_token_models import DeviceToken

router = APIRouter(prefix='/api/v1', tags=['Device tokens'])
MAX_TOKENS_PER_PERSON = 10


class TokenIn(BaseModel):
    model_config = ConfigDict(extra='forbid')
    token: str = Field(min_length=20, max_length=512)
    platform: Literal['ANDROID', 'IOS']
    app_version: str | None = Field(default=None, max_length=30)


class TokenOut(BaseModel):
    model_config = ConfigDict(extra='forbid')
    token: str = Field(min_length=20, max_length=512)


@router.put('/me/device-tokens')
def register_token(body: TokenIn, user=Depends(current), db: Session = Depends(get_db)):
    moment = datetime.now(timezone.utc)
    for attempt in range(2):
        row = db.scalar(select(DeviceToken).where(DeviceToken.token == body.token).with_for_update())
        if row is None:
            db.add(DeviceToken(user_id=user.id, token=body.token, platform=body.platform, app_version=body.app_version, last_seen_at=moment))
        else:
            row.user_id, row.platform, row.app_version, row.last_seen_at = user.id, body.platform, body.app_version, moment
        try:
            db.flush()
            break
        except IntegrityError:   # another request stored the same token first: read it again and update it
            db.rollback()
    mine = db.scalars(select(DeviceToken).where(DeviceToken.user_id == user.id).order_by(DeviceToken.last_seen_at.desc())).all()
    for old in mine[MAX_TOKENS_PER_PERSON:]:
        db.delete(old)
    db.commit()
    return {'registered': True}


@router.post('/me/device-tokens/remove')
def remove_token(body: TokenOut, user=Depends(current), db: Session = Depends(get_db)):
    """Only the signed-in person's own token is removed; any other token is ignored."""
    db.execute(delete(DeviceToken).where(DeviceToken.token == body.token, DeviceToken.user_id == user.id))
    db.commit()
    return {'removed': True}
