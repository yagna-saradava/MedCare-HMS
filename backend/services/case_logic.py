from datetime import date
from decimal import Decimal

from models.enums import case_type

STANDARD_FEES = {
    case_type.new: Decimal("1200.00"),
    case_type.old: Decimal("600.00"),
    case_type.exclusive: Decimal("0.00"),
}


def months_between(start_date: date, end_date: date) -> int:
    """Calculate whole months between two dates."""
    months = (end_date.year - start_date.year) * 12 + (
        end_date.month - start_date.month
    )
    if end_date.day < start_date.day:
        months -= 1
    return max(0, months)


def compute_case_type_and_fee(
    first_registration: date | None = None,
    is_exclusive: bool = False,
    fee_override: Decimal | float | str | None = None,
    as_of_date: date | None = None,
) -> tuple[case_type, Decimal, date]:
    """
    Computes case_type, fees, and updated first_registration date.

    Rules:
    - If is_exclusive is True -> case_type = exclusive, fees = fee_override or 0.00
    - If first_registration is None (first visit ever) -> case_type = new, fees = 1200.00
    - If <= 3 months since first_registration -> case_type = old, fees = 600.00
    - If > 3 months since first_registration -> case_type = new (renewed), first_registration = today, fees = 1200.00
    """
    today = as_of_date or date.today()

    if is_exclusive:
        fee = (
            Decimal(str(fee_override))
            if fee_override is not None
            else STANDARD_FEES[case_type.exclusive]
        )
        reg_date = first_registration or today
        return case_type.exclusive, fee, reg_date

    if first_registration is None:
        fee = (
            Decimal(str(fee_override))
            if fee_override is not None
            else STANDARD_FEES[case_type.new]
        )
        return case_type.new, fee, today

    m_diff = months_between(first_registration, today)

    if m_diff <= 3:
        fee = (
            Decimal(str(fee_override))
            if fee_override is not None
            else STANDARD_FEES[case_type.old]
        )
        return case_type.old, fee, first_registration

    fee = (
        Decimal(str(fee_override))
        if fee_override is not None
        else STANDARD_FEES[case_type.new]
    )
    return case_type.new, fee, today
