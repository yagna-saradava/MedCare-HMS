from fastapi import WebSocket

from models.enums import role


class connectionManager:
    def __init__(self):
        self.connectedDoctors: list[WebSocket] = []
        self.connectedStaff: list[WebSocket] = []

    async def connect(self, websocket: WebSocket, rl: role):
        if rl == role.doctor:
            self.connectedDoctors.append(websocket)
        elif rl == role.staff:
            self.connectedStaff.append(websocket)

    def disconnect(self, websocket: WebSocket, rl: role):
        if rl == role.doctor and websocket in self.connectedDoctors:
            self.connectedDoctors.remove(websocket)
        elif rl == role.staff and websocket in self.connectedStaff:
            self.connectedStaff.remove(websocket)

    async def broadcastChangesDoctor(self, msg: dict):
        for connection in list(self.connectedDoctors):
            try:
                await connection.send_json(msg)
            except Exception:
                if connection in self.connectedDoctors:
                    self.connectedDoctors.remove(connection)

    async def broadcastChangesStaff(self, msg: dict):
        for connection in list(self.connectedStaff):
            try:
                await connection.send_json(msg)
            except Exception:
                if connection in self.connectedStaff:
                    self.connectedStaff.remove(connection)

    async def broadcastChangesAll(self, msg: dict):
        await self.broadcastChangesDoctor(msg)
        await self.broadcastChangesStaff(msg)


manager = connectionManager()
