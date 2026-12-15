from datetime import date

from sqlalchemy import Date, cast, update
from sqlalchemy.orm import Session

from models.appointments import appointments
from models.enums import appt_status


def auto_transition_future_to_waiting(
    db: Session, target_date: date | None = None
) -> int:
    """Transitions 'future' appointments due today or earlier to 'waiting'."""
    today = target_date or date.today()

    stmt = (
        update(appointments)
        .where(
            appointments.appointment_status == appt_status.future,
            cast(appointments.appointment_date, Date) <= today,
        )
        .values(appointment_status=appt_status.waiting)
        .execution_options(synchronize_session="fetch")
    )
    result = db.execute(stmt)
    return getattr(result, "rowcount", 0) or 0
