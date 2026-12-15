import enum


class gender(enum.Enum):
    male = "male"
    female = "female"
    other = "other"


class role(enum.Enum):
    doctor = "doctor"
    staff = "staff"


class case_type(enum.Enum):
    new = "new"
    old = "old"
    exclusive = "exclusive"


class appt_status(enum.Enum):
    future = "future"
    waiting = "waiting"
    called = "called"
    ongoing = "ongoing"
    done_consultation = "done_consultation"
    done = "done"
