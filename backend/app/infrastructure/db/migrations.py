from sqlalchemy import text
from sqlalchemy.engine import Engine


def ensure_room_columns(engine: Engine) -> None:
    with engine.begin() as connection:
        columns = connection.execute(text("PRAGMA table_info(rooms)")).fetchall()
        column_names = {item[1] for item in columns}

        if "floor" not in column_names:
            connection.execute(text("ALTER TABLE rooms ADD COLUMN floor VARCHAR(50) NOT NULL DEFAULT '1F'"))
        if "map_x" not in column_names:
            connection.execute(text("ALTER TABLE rooms ADD COLUMN map_x INTEGER NOT NULL DEFAULT 50"))
        if "map_y" not in column_names:
            connection.execute(text("ALTER TABLE rooms ADD COLUMN map_y INTEGER NOT NULL DEFAULT 50"))
        if "floorplan_id" not in column_names:
            connection.execute(text("ALTER TABLE rooms ADD COLUMN floorplan_id VARCHAR(100)"))
        if "floorplan_name" not in column_names:
            connection.execute(text("ALTER TABLE rooms ADD COLUMN floorplan_name VARCHAR(120)"))
        if "tablet_width" not in column_names:
            connection.execute(text("ALTER TABLE rooms ADD COLUMN tablet_width INTEGER NOT NULL DEFAULT 1280"))
        if "tablet_height" not in column_names:
            connection.execute(text("ALTER TABLE rooms ADD COLUMN tablet_height INTEGER NOT NULL DEFAULT 800"))


def ensure_reservation_audit_schema(engine: Engine) -> None:
    with engine.begin() as connection:
        columns = connection.execute(text("PRAGMA table_info(reservations)")).fetchall()
        column_names = {item[1] for item in columns}

        if "created_ip" not in column_names:
            connection.execute(text("ALTER TABLE reservations ADD COLUMN created_ip VARCHAR(64)"))
        if "cancelled_ip" not in column_names:
            connection.execute(text("ALTER TABLE reservations ADD COLUMN cancelled_ip VARCHAR(64)"))

        connection.execute(
            text(
                """
                CREATE TABLE IF NOT EXISTS reservation_audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    reservation_id VARCHAR(36),
                    room_id INTEGER,
                    action VARCHAR(30) NOT NULL,
                    reserver_name VARCHAR(80),
                    team_name VARCHAR(80),
                    purpose VARCHAR(255),
                    start_at DATETIME,
                    end_at DATETIME,
                    client_ip VARCHAR(64),
                    user_agent VARCHAR(255),
                    detail VARCHAR(255),
                    created_at DATETIME NOT NULL
                )
                """
            )
        )

        audit_columns = connection.execute(text("PRAGMA table_info(reservation_audit_logs)")).fetchall()
        audit_column_names = {item[1] for item in audit_columns}
        if "reserver_name" not in audit_column_names:
            connection.execute(text("ALTER TABLE reservation_audit_logs ADD COLUMN reserver_name VARCHAR(80)"))
        if "team_name" not in audit_column_names:
            connection.execute(text("ALTER TABLE reservation_audit_logs ADD COLUMN team_name VARCHAR(80)"))
        if "purpose" not in audit_column_names:
            connection.execute(text("ALTER TABLE reservation_audit_logs ADD COLUMN purpose VARCHAR(255)"))
        if "start_at" not in audit_column_names:
            connection.execute(text("ALTER TABLE reservation_audit_logs ADD COLUMN start_at DATETIME"))
        if "end_at" not in audit_column_names:
            connection.execute(text("ALTER TABLE reservation_audit_logs ADD COLUMN end_at DATETIME"))
