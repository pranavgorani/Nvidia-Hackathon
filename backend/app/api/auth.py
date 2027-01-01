import logging
import re
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import CurrentMemberContext, get_current_member
from app.core.rate_limit import auth_rate_limiter, client_ip
from app.core.security import create_access_token, get_password_hash, verify_dummy_password, verify_password
from app.db.models import Organization, OrganizationMember, User

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class RegisterRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=8, max_length=72)
    organization_name: str = Field(default="My Real Estate Team", min_length=1, max_length=255)

    @field_validator("full_name", "organization_name")
    @classmethod
    def nonblank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Enter a valid name.")
        return cleaned

    @field_validator("password")
    @classmethod
    def password_length(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password exceeds the 72-byte limit.")
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: Dict[str, Any]
    organizations: List[Dict[str, Any]]
    active_organization_id: str


@router.post("/register", response_model=TokenResponse)
async def register(
    req: RegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    auth_rate_limiter.check(f"register:{client_ip(request)}")
    normalized_email = str(req.email).strip().lower()

    stmt = select(User.id).where(func.lower(User.email) == normalized_email)
    if (await db.execute(stmt)).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    user = User(
        email=normalized_email,
        full_name=req.full_name,
        hashed_password=get_password_hash(req.password),
        is_active=True,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        ) from exc

    slug = re.sub(r"[^a-z0-9]+", "-", req.organization_name.lower()).strip("-") or "org"
    slug = f"{slug}-{user.id[:8]}"
    org = Organization(name=req.organization_name, slug=slug, is_demo_guest=False)
    db.add(org)
    await db.flush()

    member = OrganizationMember(user_id=user.id, organization_id=org.id, role="owner")
    db.add(member)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        ) from exc

    await db.refresh(user)
    token = create_access_token({"sub": user.id, "email": user.email})
    logger.info("Registered user_id=%s org_id=%s", user.id, org.id)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "full_name": user.full_name},
        "organizations": [{"id": org.id, "name": org.name, "role": "owner", "is_demo_guest": False}],
        "active_organization_id": org.id,
    }


@router.post("/login", response_model=TokenResponse)
async def login(
    req: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    auth_rate_limiter.check(f"login:{client_ip(request)}")
    normalized_email = str(req.email).strip().lower()

    stmt = select(User).where(func.lower(User.email) == normalized_email)
    users = (await db.execute(stmt)).scalars().all()
    user = next((candidate for candidate in users if candidate.email == normalized_email), None)
    if not user and len(users) == 1:
        user = users[0]

    if not user:
        verify_dummy_password(req.password)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not verify_password(req.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been disabled.",
        )

    m_stmt = (
        select(OrganizationMember, Organization)
        .join(Organization, OrganizationMember.organization_id == Organization.id)
        .where(OrganizationMember.user_id == user.id)
    )
    m_rows = (await db.execute(m_stmt)).all()
    if not m_rows:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User has no active organization membership.",
        )

    org_list = [
        {"id": org.id, "name": org.name, "role": member.role, "is_demo_guest": bool(org.is_demo_guest)}
        for member, org in m_rows
    ]
    active_org_id = org_list[0]["id"]

    token = create_access_token({"sub": user.id, "email": user.email})
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "full_name": user.full_name},
        "organizations": org_list,
        "active_organization_id": active_org_id,
    }


@router.get("/me")
async def get_me(
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    m_stmt = (
        select(OrganizationMember, Organization)
        .join(Organization, OrganizationMember.organization_id == Organization.id)
        .where(OrganizationMember.user_id == member.user.id)
    )
    orgs = [
        {"id": o.id, "name": o.name, "role": m.role, "is_demo_guest": bool(o.is_demo_guest)}
        for m, o in (await db.execute(m_stmt)).all()
    ]

    return {
        "user": {
            "id": member.user.id,
            "email": member.user.email,
            "full_name": member.user.full_name,
        },
        "current_organization": {
            "id": member.organization.id,
            "name": member.organization.name,
            "role": member.role,
            "is_demo_guest": bool(member.organization.is_demo_guest),
        },
        "organizations": orgs,
    }
