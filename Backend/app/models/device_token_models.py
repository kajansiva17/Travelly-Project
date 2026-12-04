# Phone push tokens (migration 0044): one row per installed app, so the server can send a push to a person's phone.
from sqlalchemy import Table, Column, CheckConstraint, ForeignKey, Index, text
from sqlalchemy import String, DateTime
from sqlalchemy.dialects.postgresql import UUID
from app.models import Base

device_tokens_table = Table('device_tokens', Base.metadata,
    Column('id', UUID(as_uuid=True), nullable=False, server_default=text('gen_random_uuid()'), primary_key=True),
    Column('created_at', DateTime(timezone=True), nullable=False, server_default=text('now()')),
    Column('last_seen_at', DateTime(timezone=True), nullable=False, server_default=text('now()')),
    Column('user_id', UUID(as_uuid=True), ForeignKey('users.id', name='fk_device_tokens_user', ondelete='CASCADE'), nullable=False),
    Column('token', String(512), nullable=False, unique=True),
    Column('platform', String(10), nullable=False),
    Column('app_version', String(30), nullable=True),
    CheckConstraint("platform IN ('ANDROID','IOS')", name='ck_device_tokens_platform'),
    CheckConstraint('char_length(token)>=20', name='ck_device_tokens_token'))
Index('ix_device_tokens_user', device_tokens_table.c.user_id)


class DeviceToken(Base):
    __table__ = device_tokens_table
