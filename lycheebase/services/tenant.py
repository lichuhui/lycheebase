"""Tenant provisioning services (PRD M1).

Signup provisions the user's account: a fresh ``XX####`` account in multi-tenant
mode, or the shared default account in single-tenant mode. All writes are scoped
to an Iceaxe ``DBConnection`` so callers control the transaction.
"""

from iceaxe import DBConnection, select

from lycheebase.config import get_config
from lycheebase.models import Account, User, UserAccountMembership
from lycheebase.services.account_code import AccountCodeGenerator


async def generate_account_code(db: DBConnection) -> str:
    """Generate the next unused XX#### account code."""
    rows = await db.exec(select(Account.code))
    return AccountCodeGenerator.generate(code for code in rows)


async def get_or_create_default_account(db: DBConnection) -> Account:
    """Find or create the single-tenant shared account."""
    config = get_config()
    accounts = await db.exec(
        select(Account).where(Account.is_single_tenant == True)  # noqa: E712
    )
    if accounts:
        return accounts[0]
    account = Account(
        code=await generate_account_code(db),
        name=config.APP_NAME,
        is_single_tenant=True,
    )
    await db.insert([account])
    return account


async def provision_account_for_signup(db: DBConnection, email: str) -> Account:
    """Attach ``email``'s user to an account, creating one if needed.

    Multi-tenant: a new personal account (admin, default membership).
    Single-tenant: the shared default account (member role).
    Returns the account the user was provisioned into.
    """
    config = get_config()
    user = (await db.exec(select(User).where(User.email == email)))[0]

    if config.SINGLE_TENANT:
        account = await get_or_create_default_account(db)
        role = "user"
    else:
        existing_codes = await db.exec(select(Account.code))
        account = Account(
            code=AccountCodeGenerator.generate(existing_codes),
            name=f"{email.split('@')[0]}'s account",
        )
        await db.insert([account])
        role = "admin"

    membership = UserAccountMembership(
        user_id=user.id,
        account_id=account.id,
        role=role,
        is_default=True,
    )
    await db.insert([membership])
    return account
