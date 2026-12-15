from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session

from database import queryDBforAppts, queryDBforQueue
from schema.appointments import appointmentsQueue
from schema.queue import patientQueue
from websocket_manager import manager


async def broadcast_queue_and_appts(db: Session):
    try:
        appts = queryDBforAppts(db)
        sendable_appts = jsonable_encoder(
            [appointmentsQueue(**row_dict) for row_dict in appts]
        )
        await manager.broadcastChangesStaff(
            {"query": "updatedAppts", "appts": sendable_appts}
        )

        queue = queryDBforQueue(db)
        sendable_queue = jsonable_encoder(
            [patientQueue(**row_dict) for row_dict in queue]
        )
        await manager.broadcastChangesDoctor(
            {"query": "updatedQueue", "queue": sendable_queue}
        )
    except Exception as e:
        print("Error during websocket broadcast:", e)
