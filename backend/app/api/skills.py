from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.database import get_db
from app.core.deps import get_current_member, CurrentMemberContext
from app.db.models import Skill

router = APIRouter(prefix="/api/skills", tags=["Skills"])

# Older databases contain catalog entries for experimental, unimplemented skills.
def available_skills():
    return select(Skill).where(Skill.is_enabled.is_(True), Skill.skill_id == "property_intake_agent")

@router.get("")
async def list_skills(
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    stmt = available_skills().order_by(Skill.name.asc())
    res = await db.execute(stmt)
    return res.scalars().all()

@router.get("/{skill_id}")
async def get_skill(
    skill_id: str,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    stmt = available_skills().where(Skill.skill_id == skill_id)
    res = await db.execute(stmt)
    skill = res.scalar_one_or_none()
    if not skill:
        raise HTTPException(status_code=404, detail="Skill not found.")
    return skill

