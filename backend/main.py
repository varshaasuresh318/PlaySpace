from base64 import b64encode
from contextlib import asynccontextmanager
from datetime import date, datetime, time, timedelta, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
from typing import Literal, Optional
from urllib import error as urllib_error
from urllib import request as urllib_request

from fastapi import FastAPI, Header, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

try:
    from backend.ml.demand_model import (
        generate_forecast_bundle,
        load_or_train_artifact,
        predict_facility_slot,
        train_and_evaluate,
    )
except ModuleNotFoundError:
    from ml.demand_model import (
        generate_forecast_bundle,
        load_or_train_artifact,
        predict_facility_slot,
        train_and_evaluate,
    )

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "playspace.db"


def read_local_env_file(env_path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not env_path.is_file():
        return values
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key:
                values[key] = val
    except OSError:
        return values
    return values


def get_razorpay_credentials() -> tuple[str, str]:
    key_id = os.getenv("RAZORPAY_KEY_ID", "").strip()
    key_secret = os.getenv("RAZORPAY_KEY_SECRET", "").strip()
    if key_id and key_secret:
        return key_id, key_secret

    for candidate in (BASE_DIR / ".env", BASE_DIR.parent / ".env"):
        env_values = read_local_env_file(candidate)
        key_id = key_id or env_values.get("RAZORPAY_KEY_ID", "").strip()
        key_secret = key_secret or env_values.get("RAZORPAY_KEY_SECRET", "").strip()
        if key_id and key_secret:
            return key_id, key_secret

    return "", ""

ALL_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

SEED_FACILITIES = [
    {
        "id": 1,
        "name": "City Sports Arena",
        "type": "Government",
        "sport": "Football",
        "location": "Central Bengaluru",
        "price": 500,
        "rating": 4.8,
        "description": "Outdoor football ground for matches and practice.",
        "address": "Kasturba Road, Near Cubbon Park, Central Bengaluru 560001",
        "timings": "06:00 AM – 09:00 PM",
        "opening_time": "06:00",
        "closing_time": "21:00",
        "available_days": ALL_DAYS,
        "slot_duration_minutes": 60,
        "booking_restrictions": "Maximum 2 consecutive slots per team per day.",
        "surface": "Natural Grass Turf (11-a-side & 7-a-side)",
        "capacity": "Up to 22 players per slot",
        "contact_phone": "+91 80 2286 4100",
        "amenities": [
            "Floodlights for evening matches",
            "Changing rooms & lockers",
            "Drinking water stations",
            "Two-wheeler & car parking",
            "First-aid support desk",
        ],
        "rules": [
            "Valid government or student ID required at entry gate.",
            "Rubber-stud or turf shoes only; metal studs are not permitted.",
            "Public municipal slots are allocated up to 7 days in advance.",
            "Cancellations must be requested at least 12 hours prior.",
        ],
    },
    {
        "id": 2,
        "name": "Community Play Court",
        "type": "Community",
        "sport": "Badminton",
        "location": "Whitefield",
        "price": 200,
        "rating": 4.6,
        "description": "Neighborhood court for games and recreation.",
        "address": "ITPL Main Road, Brookefield Layout, Whitefield, Bengaluru 560066",
        "timings": "05:30 AM – 10:00 PM",
        "opening_time": "05:30",
        "closing_time": "22:00",
        "available_days": ALL_DAYS,
        "slot_duration_minutes": 60,
        "booking_restrictions": "Maximum 2 consecutive hours during peak evening hours.",
        "surface": "Cushioned Synthetic Indoor Mat (4 Courts)",
        "capacity": "Up to 4 players per court",
        "contact_phone": "+91 80 4125 8930",
        "amenities": [
            "4 indoor non-marking courts",
            "Ventilated spectator gallery",
            "Drinking water & washrooms",
            "Basic racket & shuttle rental desk",
            "Neighborhood cycle & car parking",
        ],
        "rules": [
            "Non-marking indoor badminton shoes are mandatory on all courts.",
            "Maximum 2 consecutive hours per group during peak evening hours.",
            "Community members receive priority morning slots (05:30 AM – 08:00 AM).",
            "Maintain court cleanliness; food is restricted to the lounge area.",
        ],
    },
    {
        "id": 3,
        "name": "Elite Sports Club",
        "type": "Private",
        "sport": "Tennis",
        "location": "Indiranagar",
        "price": 800,
        "rating": 4.9,
        "description": "Tennis courts for players of different skill levels.",
        "address": "100 Feet Road, HAL 2nd Stage, Indiranagar, Bengaluru 560038",
        "timings": "06:00 AM – 10:30 PM",
        "opening_time": "06:00",
        "closing_time": "22:30",
        "available_days": ALL_DAYS,
        "slot_duration_minutes": 60,
        "booking_restrictions": "Coaching sessions require prior management approval.",
        "surface": "ITF-Standard Acrylic Hard Courts (3 Courts)",
        "capacity": "Up to 4 players per court",
        "contact_phone": "+91 80 4092 7711",
        "amenities": [
            "LED competition-grade floodlights",
            "Shower & locker facilities",
            "Pro shop & stringing assistance",
            "Covered seating & hydration bar",
            "Dedicated valet parking",
        ],
        "rules": [
            "Proper tennis attire and non-marking court shoes required.",
            "Non-members may access pay-and-play slots outside club tournament hours.",
            "Coaching sessions require prior approval from club management.",
            "Slot changes or rescheduling allowed up to 6 hours before start time.",
        ],
    },
    {
        "id": 4,
        "name": "Urban Cricket Ground",
        "type": "Government",
        "sport": "Cricket",
        "location": "Jayanagar",
        "price": 600,
        "rating": 4.7,
        "description": "Cricket ground for group games and practice.",
        "address": "4th Block, Near Madhavan Park, Jayanagar, Bengaluru 560011",
        "timings": "06:00 AM – 06:30 PM",
        "opening_time": "06:00",
        "closing_time": "18:30",
        "available_days": ALL_DAYS,
        "slot_duration_minutes": 90,
        "booking_restrictions": "Ground maintenance break applies from 12:30 PM to 02:00 PM.",
        "surface": "Turf Center Pitch + 3 Practice Nets",
        "capacity": "Up to 22 players (match) / 6 players (nets)",
        "contact_phone": "+91 80 2653 1940",
        "amenities": [
            "Maintained turf pitch & boundary marking",
            "3 enclosed practice nets",
            "Pavilion shade & team benches",
            "Drinking water & public restrooms",
            "Easy metro & bus connectivity",
        ],
        "rules": [
            "Teams must bring their own protective gear for leather-ball practice.",
            "Tennis-ball weekend slots are open to all neighborhood teams.",
            "Ground maintenance breaks apply between 12:30 PM and 02:00 PM.",
            "Keep boundary areas clear of litter after matches.",
        ],
    },
]


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def hash_password(password: str, salt: Optional[str] = None) -> tuple[str, str]:
    actual_salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        actual_salt.encode("utf-8"),
        100_000,
    ).hex()
    return actual_salt, digest


def verify_password(password: str, salt: str, expected_hash: str) -> bool:
    _, computed = hash_password(password, salt)
    return hmac.compare_digest(computed, expected_hash)


def format_time_12h(time_24: str) -> str:
    parsed = datetime.strptime(time_24, "%H:%M")
    return parsed.strftime("%I:%M %p")


def parse_12h_to_24h(text: str, fallback: str) -> str:
    cleaned = text.strip().upper()
    for fmt in ("%I:%M %p", "%H:%M"):
        try:
            return datetime.strptime(cleaned, fmt).strftime("%H:%M")
        except ValueError:
            continue
    return fallback


def parse_timings_range(timings_str: str) -> tuple[str, str]:
    parts = re.split(r"\s*[–-]\s*", timings_str.strip())
    if len(parts) == 2:
        return (
            parse_12h_to_24h(parts[0], "06:00"),
            parse_12h_to_24h(parts[1], "21:00"),
        )
    return "06:00", "21:00"


def validate_hhmm(value: str, label: str) -> str:
    cleaned = value.strip()
    if not re.fullmatch(r"\d{2}:\d{2}", cleaned):
        raise HTTPException(
            status_code=400, detail=f"{label} must be in HH:MM format."
        )
    try:
        datetime.strptime(cleaned, "%H:%M")
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail=f"Invalid {label.lower()}."
        ) from exc
    return cleaned


def time_to_minutes(hhmm: str) -> int:
    h, m = map(int, hhmm.split(":"))
    return h * 60 + m


def minutes_to_hhmm(total_minutes: int) -> str:
    h = total_minutes // 60
    m = total_minutes % 60
    return f"{h:02d}:{m:02d}"


def load_facility_relations(
    conn: sqlite3.Connection, facility_id: int
) -> tuple[list[str], list[str], list[dict]]:
    amenities_rows = conn.execute(
        "SELECT name FROM facility_amenities WHERE facility_id = ? ORDER BY id ASC",
        (facility_id,),
    ).fetchall()
    rules_rows = conn.execute(
        "SELECT rule_text FROM facility_rules WHERE facility_id = ? ORDER BY id ASC",
        (facility_id,),
    ).fetchall()
    hours_rows = conn.execute(
        """
        SELECT day_of_week, opening_time, closing_time, slot_duration_minutes
        FROM facility_operating_hours
        WHERE facility_id = ?
        ORDER BY id ASC
        """,
        (facility_id,),
    ).fetchall()

    return (
        [r["name"] for r in amenities_rows],
        [r["rule_text"] for r in rules_rows],
        [
            {
                "day_of_week": r["day_of_week"],
                "opening_time": r["opening_time"],
                "closing_time": r["closing_time"],
                "slot_duration_minutes": r["slot_duration_minutes"],
            }
            for r in hours_rows
        ],
    )


def row_to_facility(conn: sqlite3.Connection, row: sqlite3.Row) -> dict:
    amenities, rules, operating_hours = load_facility_relations(conn, row["id"])

    if not amenities and row["amenities_json"]:
        amenities = json.loads(row["amenities_json"])
    if not rules and row["rules_json"]:
        rules = json.loads(row["rules_json"])

    available_days = (
        json.loads(row["available_days_json"])
        if row["available_days_json"]
        else list(ALL_DAYS)
    )
    opening_time = row["opening_time"] or "06:00"
    closing_time = row["closing_time"] or "21:00"
    slot_duration = row["slot_duration_minutes"] or 60

    return {
        "id": row["id"],
        "name": row["name"],
        "type": row["type"],
        "sport": row["sport"],
        "location": row["location"],
        "address": row["address"],
        "price": row["price"],
        "rating": row["rating"],
        "description": row["description"],
        "timings": row["timings"],
        "opening_time": opening_time,
        "closing_time": closing_time,
        "available_days": available_days,
        "slot_duration_minutes": slot_duration,
        "booking_restrictions": row["booking_restrictions"] or "",
        "surface": row["surface"],
        "capacity": row["capacity"],
        "contact_phone": row["contact_phone"],
        "owner_user_id": row["owner_user_id"],
        "amenities": amenities,
        "rules": rules,
        "operating_hours": operating_hours,
    }


def replace_facility_relations(
    conn: sqlite3.Connection,
    facility_id: int,
    amenities: list[str],
    rules: list[str],
    available_days: list[str],
    opening_time: str,
    closing_time: str,
    slot_duration_minutes: int,
) -> None:
    conn.execute(
        "DELETE FROM facility_amenities WHERE facility_id = ?", (facility_id,)
    )
    conn.execute(
        "DELETE FROM facility_rules WHERE facility_id = ?", (facility_id,)
    )
    conn.execute(
        "DELETE FROM facility_operating_hours WHERE facility_id = ?",
        (facility_id,),
    )

    for amenity in amenities:
        conn.execute(
            "INSERT INTO facility_amenities (facility_id, name) VALUES (?, ?)",
            (facility_id, amenity),
        )
    for rule in rules:
        conn.execute(
            "INSERT INTO facility_rules (facility_id, rule_text) VALUES (?, ?)",
            (facility_id, rule),
        )
    for day in available_days:
        conn.execute(
            """
            INSERT INTO facility_operating_hours (
                facility_id, day_of_week, opening_time, closing_time, slot_duration_minutes
            ) VALUES (?, ?, ?, ?, ?)
            """,
            (facility_id, day, opening_time, closing_time, slot_duration_minutes),
        )


def ensure_column(
    conn: sqlite3.Connection, table: str, column: str, definition: str
) -> None:
    existing = {
        row["name"]
        for row in conn.execute(f"PRAGMA table_info({table})").fetchall()
    }
    if column not in existing:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def init_db() -> None:
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                role TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS facilities (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                type TEXT NOT NULL,
                sport TEXT NOT NULL,
                location TEXT NOT NULL,
                address TEXT NOT NULL,
                price INTEGER NOT NULL,
                rating REAL NOT NULL DEFAULT 4.5,
                description TEXT NOT NULL,
                timings TEXT NOT NULL,
                opening_time TEXT NOT NULL DEFAULT '06:00',
                closing_time TEXT NOT NULL DEFAULT '21:00',
                available_days_json TEXT NOT NULL DEFAULT '["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]',
                slot_duration_minutes INTEGER NOT NULL DEFAULT 60,
                booking_restrictions TEXT NOT NULL DEFAULT '',
                surface TEXT NOT NULL,
                capacity TEXT NOT NULL,
                contact_phone TEXT NOT NULL,
                amenities_json TEXT NOT NULL,
                rules_json TEXT NOT NULL,
                owner_user_id INTEGER,
                created_at TEXT NOT NULL,
                FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE SET NULL
            )
            """
        )

        # Safely migrate existing facilities table if upgrading from earlier schema
        ensure_column(
            conn, "facilities", "opening_time", "TEXT NOT NULL DEFAULT '06:00'"
        )
        ensure_column(
            conn, "facilities", "closing_time", "TEXT NOT NULL DEFAULT '21:00'"
        )
        ensure_column(
            conn,
            "facilities",
            "available_days_json",
            'TEXT NOT NULL DEFAULT \'["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]\'',
        )
        ensure_column(
            conn,
            "facilities",
            "slot_duration_minutes",
            "INTEGER NOT NULL DEFAULT 60",
        )
        ensure_column(
            conn,
            "facilities",
            "booking_restrictions",
            "TEXT NOT NULL DEFAULT ''",
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS facility_amenities (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                facility_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                FOREIGN KEY (facility_id) REFERENCES facilities (id) ON DELETE CASCADE
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS facility_rules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                facility_id INTEGER NOT NULL,
                rule_text TEXT NOT NULL,
                FOREIGN KEY (facility_id) REFERENCES facilities (id) ON DELETE CASCADE
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS facility_operating_hours (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                facility_id INTEGER NOT NULL,
                day_of_week TEXT NOT NULL,
                opening_time TEXT NOT NULL,
                closing_time TEXT NOT NULL,
                slot_duration_minutes INTEGER NOT NULL DEFAULT 60,
                FOREIGN KEY (facility_id) REFERENCES facilities (id) ON DELETE CASCADE
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS bookings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                booking_ref TEXT NOT NULL UNIQUE,
                facility_id INTEGER NOT NULL,
                player_user_id INTEGER NOT NULL,
                player_name TEXT NOT NULL,
                player_phone TEXT NOT NULL,
                player_email TEXT NOT NULL,
                team_size INTEGER NOT NULL DEFAULT 1,
                notes TEXT NOT NULL DEFAULT '',
                booking_date TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                duration_minutes INTEGER NOT NULL,
                hourly_rate INTEGER NOT NULL,
                total_amount INTEGER NOT NULL,
                booking_status TEXT NOT NULL DEFAULT 'pending',
                owner_notes TEXT NOT NULL DEFAULT '',
                payment_method TEXT NOT NULL,
                payment_status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (facility_id) REFERENCES facilities (id) ON DELETE CASCADE,
                FOREIGN KEY (player_user_id) REFERENCES users (id) ON DELETE CASCADE
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS payments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                booking_id INTEGER NOT NULL,
                payment_method TEXT NOT NULL,
                gateway_provider TEXT NOT NULL,
                payment_status TEXT NOT NULL DEFAULT 'pending',
                amount_inr INTEGER NOT NULL,
                amount_paise INTEGER NOT NULL,
                gateway_order_id TEXT,
                gateway_payment_id TEXT,
                gateway_signature TEXT,
                mode TEXT NOT NULL DEFAULT 'venue',
                failure_reason TEXT NOT NULL DEFAULT '',
                verified_at TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (booking_id) REFERENCES bookings (id) ON DELETE CASCADE
            )
            """
        )

        ensure_column(
            conn,
            "payments",
            "failure_reason",
            "TEXT NOT NULL DEFAULT ''",
        )

        existing_count = conn.execute(
            "SELECT COUNT(*) FROM facilities"
        ).fetchone()[0]

        if existing_count == 0:
            now = datetime.now(timezone.utc).isoformat()
            for item in SEED_FACILITIES:
                conn.execute(
                    """
                    INSERT INTO facilities (
                        id, name, type, sport, location, address, price, rating,
                        description, timings, opening_time, closing_time,
                        available_days_json, slot_duration_minutes, booking_restrictions,
                        surface, capacity, contact_phone,
                        amenities_json, rules_json, owner_user_id, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        item["id"],
                        item["name"],
                        item["type"],
                        item["sport"],
                        item["location"],
                        item["address"],
                        item["price"],
                        item["rating"],
                        item["description"],
                        item["timings"],
                        item["opening_time"],
                        item["closing_time"],
                        json.dumps(item["available_days"]),
                        item["slot_duration_minutes"],
                        item["booking_restrictions"],
                        item["surface"],
                        item["capacity"],
                        item["contact_phone"],
                        json.dumps(item["amenities"]),
                        json.dumps(item["rules"]),
                        None,
                        now,
                    ),
                )
                replace_facility_relations(
                    conn,
                    item["id"],
                    item["amenities"],
                    item["rules"],
                    item["available_days"],
                    item["opening_time"],
                    item["closing_time"],
                    item["slot_duration_minutes"],
                )
        else:
            # Backfill normalized relational rows & parsed timings for existing DB rows
            rows = conn.execute("SELECT * FROM facilities").fetchall()
            for row in rows:
                fid = row["id"]
                parsed_open, parsed_close = parse_timings_range(row["timings"])
                actual_open = row["opening_time"] or parsed_open
                actual_close = row["closing_time"] or parsed_close
                if row["timings"] and (
                    row["opening_time"] == "06:00"
                    and row["closing_time"] == "21:00"
                    and (parsed_open != "06:00" or parsed_close != "21:00")
                ):
                    actual_open, actual_close = parsed_open, parsed_close
                    conn.execute(
                        "UPDATE facilities SET opening_time = ?, closing_time = ? WHERE id = ?",
                        (actual_open, actual_close, fid),
                    )

                has_amenities = conn.execute(
                    "SELECT COUNT(*) FROM facility_amenities WHERE facility_id = ?",
                    (fid,),
                ).fetchone()[0]
                if has_amenities == 0 and row["amenities_json"]:
                    for item in json.loads(row["amenities_json"]):
                        conn.execute(
                            "INSERT INTO facility_amenities (facility_id, name) VALUES (?, ?)",
                            (fid, item),
                        )

                has_rules = conn.execute(
                    "SELECT COUNT(*) FROM facility_rules WHERE facility_id = ?",
                    (fid,),
                ).fetchone()[0]
                if has_rules == 0 and row["rules_json"]:
                    for item in json.loads(row["rules_json"]):
                        conn.execute(
                            "INSERT INTO facility_rules (facility_id, rule_text) VALUES (?, ?)",
                            (fid, item),
                        )

                has_hours = conn.execute(
                    "SELECT COUNT(*) FROM facility_operating_hours WHERE facility_id = ?",
                    (fid,),
                ).fetchone()[0]
                if has_hours == 0:
                    days = (
                        json.loads(row["available_days_json"])
                        if row["available_days_json"]
                        else list(ALL_DAYS)
                    )
                    slot_dur = row["slot_duration_minutes"] or 60
                    for d in days:
                        conn.execute(
                            """
                            INSERT INTO facility_operating_hours (
                                facility_id, day_of_week, opening_time, closing_time, slot_duration_minutes
                            ) VALUES (?, ?, ?, ?, ?)
                            """,
                            (fid, d, actual_open, actual_close, slot_dur),
                        )

        conn.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="PlaySpace API",
    description="Sports Facility Discovery and Booking Platform",
    version="2.0.0",
    lifespan=lifespan,
)

def get_allowed_cors_origins() -> list[str]:
    origins = [
        "https://play-space-mu.vercel.app",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    extra_raw = os.getenv("CORS_ORIGINS", "")
    for item in extra_raw.split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned and cleaned not in origins:
            origins.append(cleaned)
    return origins


app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_cors_origins(),
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class FacilityPayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    type: Literal["Government", "Community", "Private"]
    sport: str = Field(..., min_length=2, max_length=60)
    location: str = Field(..., min_length=2, max_length=120)
    address: str = Field(..., min_length=5, max_length=250)
    price: int = Field(..., ge=0, le=100000)
    description: str = Field(..., min_length=10, max_length=800)
    opening_time: str = Field(..., min_length=5, max_length=5)
    closing_time: str = Field(..., min_length=5, max_length=5)
    available_days: list[str] = Field(..., min_length=1)
    slot_duration_minutes: int = Field(..., ge=30, le=240)
    booking_restrictions: str = Field(default="", max_length=300)
    surface: str = Field(..., min_length=2, max_length=120)
    capacity: str = Field(..., min_length=2, max_length=100)
    contact_phone: str = Field(..., min_length=5, max_length=40)
    amenities: list[str] = Field(..., min_length=1)
    rules: list[str] = Field(..., min_length=1)


class SignUpRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=150)
    role: Literal["player", "owner"] = "player"
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)


class BookingCreateRequest(BaseModel):
    facility_id: int
    booking_date: str
    start_time: str
    end_time: str
    player_name: str = Field(..., min_length=2, max_length=100)
    player_phone: str = Field(..., min_length=5, max_length=40)
    player_email: str = Field(..., min_length=5, max_length=150)
    team_size: int = Field(default=1, ge=1, le=50)
    notes: str = Field(default="", max_length=400)
    payment_method: Literal["pay_at_venue", "online"]


class OwnerBookingStatusRequest(BaseModel):
    status: Literal["confirmed", "rejected", "cancelled"]
    owner_notes: str = Field(default="", max_length=300)


class CreatePaymentOrderRequest(BaseModel):
    booking_id: int


class VerifyPaymentRequest(BaseModel):
    booking_id: int
    razorpay_order_id: str = Field(..., min_length=5, max_length=120)
    razorpay_payment_id: str = Field(..., min_length=5, max_length=120)
    razorpay_signature: str = Field(..., min_length=10, max_length=256)


class DemandPredictionRequest(BaseModel):
    facility_id: int
    booking_date: str
    start_time: str


class RecordPaymentFailureRequest(BaseModel):
    booking_id: int
    razorpay_order_id: str = Field(..., min_length=5, max_length=120)
    razorpay_payment_id: Optional[str] = Field(default=None, max_length=120)
    error_code: str = Field(default="", max_length=80)
    error_description: str = Field(default="", max_length=300)


def get_user_from_token(authorization: Optional[str]) -> Optional[dict]:
    if not authorization or not authorization.startswith("Bearer "):
        return None

    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        return None

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT users.id, users.full_name, users.email, users.role
            FROM sessions
            JOIN users ON users.id = sessions.user_id
            WHERE sessions.token = ?
            """,
            (token,),
        ).fetchone()

    if not row:
        return None

    return {
        "id": row["id"],
        "full_name": row["full_name"],
        "email": row["email"],
        "role": row["role"],
    }


def require_user(authorization: Optional[str]) -> dict:
    user = get_user_from_token(authorization)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Please log in to continue.",
        )
    return user


def require_owner(authorization: Optional[str]) -> dict:
    user = require_user(authorization)
    if user["role"] != "owner":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Facility Owner accounts can perform this action.",
        )
    return user


def validate_facility_payload(payload: FacilityPayload) -> tuple[list[str], list[str], list[str], str, str, str]:
    open_24 = validate_hhmm(payload.opening_time, "Opening time")
    close_24 = validate_hhmm(payload.closing_time, "Closing time")
    if time_to_minutes(open_24) >= time_to_minutes(close_24):
        raise HTTPException(
            status_code=400,
            detail="Closing time must be later than opening time.",
        )

    cleaned_days = [d.strip() for d in payload.available_days if d.strip() in ALL_DAYS]
    # Keep canonical weekday order and remove duplicates
    canonical_days = [d for d in ALL_DAYS if d in set(cleaned_days)]
    if not canonical_days:
        raise HTTPException(
            status_code=400,
            detail="Please select at least one available operating day.",
        )

    cleaned_amenities = [a.strip() for a in payload.amenities if a.strip()]
    if not cleaned_amenities:
        raise HTTPException(
            status_code=400,
            detail="At least one amenity is required.",
        )

    cleaned_rules = [r.strip() for r in payload.rules if r.strip()]
    if not cleaned_rules:
        raise HTTPException(
            status_code=400,
            detail="At least one facility rule is required.",
        )

    timings_display = f"{format_time_12h(open_24)} – {format_time_12h(close_24)}"
    return (
        cleaned_amenities,
        cleaned_rules,
        canonical_days,
        open_24,
        close_24,
        timings_display,
    )


def generate_slots_for_facility(
    conn: sqlite3.Connection, facility: dict, target_date_str: str
) -> dict:
    try:
        target_date = datetime.strptime(target_date_str, "%Y-%m-%d").date()
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail="Invalid date format. Use YYYY-MM-DD."
        ) from exc

    now_local = datetime.now()
    today = now_local.date()

    if target_date < today:
        return {
            "date": target_date_str,
            "is_open": False,
            "message": "Past dates cannot be booked.",
            "slots": [],
        }

    day_name = target_date.strftime("%a")
    available_days = facility["available_days"]
    if day_name not in available_days:
        return {
            "date": target_date_str,
            "is_open": False,
            "message": f"{facility['name']} is closed on {target_date.strftime('%A')}s.",
            "slots": [],
        }

    open_mins = time_to_minutes(facility["opening_time"])
    close_mins = time_to_minutes(facility["closing_time"])
    step_mins = int(facility["slot_duration_minutes"] or 60)

    active_bookings = conn.execute(
        """
        SELECT start_time, end_time, booking_status
        FROM bookings
        WHERE facility_id = ?
          AND booking_date = ?
          AND booking_status IN ('pending', 'confirmed')
        """,
        (facility["id"], target_date_str),
    ).fetchall()

    booked_intervals = [
        (time_to_minutes(b["start_time"]), time_to_minutes(b["end_time"]))
        for b in active_bookings
    ]

    now_minutes = now_local.hour * 60 + now_local.minute
    slots: list[dict] = []
    cursor = open_mins

    while cursor + step_mins <= close_mins:
        slot_start = cursor
        slot_end = cursor + step_mins
        start_str = minutes_to_hhmm(slot_start)
        end_str = minutes_to_hhmm(slot_end)
        label = f"{format_time_12h(start_str)} – {format_time_12h(end_str)}"
        slot_price = round((facility["price"] * step_mins) / 60)

        is_past_time = target_date == today and slot_start <= now_minutes
        is_overlapping = any(
            slot_start < b_end and b_start < slot_end
            for b_start, b_end in booked_intervals
        )

        available = not is_past_time and not is_overlapping
        reason = ""
        if is_past_time:
            reason = "Past time"
        elif is_overlapping:
            reason = "Booked"

        slots.append(
            {
                "start_time": start_str,
                "end_time": end_str,
                "label": label,
                "duration_minutes": step_mins,
                "price": slot_price,
                "available": available,
                "reason": reason,
            }
        )
        cursor += step_mins

    return {
        "date": target_date_str,
        "is_open": True,
        "message": "" if slots else "No time slots configured within operating hours.",
        "slots": slots,
    }


def row_to_booking(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "booking_ref": row["booking_ref"],
        "facility_id": row["facility_id"],
        "facility_name": row["facility_name"],
        "facility_sport": row["facility_sport"],
        "facility_type": row["facility_type"],
        "facility_location": row["facility_location"],
        "player_user_id": row["player_user_id"],
        "player_name": row["player_name"],
        "player_phone": row["player_phone"],
        "player_email": row["player_email"],
        "team_size": row["team_size"],
        "notes": row["notes"],
        "booking_date": row["booking_date"],
        "start_time": row["start_time"],
        "end_time": row["end_time"],
        "time_label": f"{format_time_12h(row['start_time'])} – {format_time_12h(row['end_time'])}",
        "duration_minutes": row["duration_minutes"],
        "hourly_rate": row["hourly_rate"],
        "total_amount": row["total_amount"],
        "booking_status": row["booking_status"],
        "owner_notes": row["owner_notes"],
        "payment_method": row["payment_method"],
        "payment_status": row["payment_status"],
        "payment_mode": row["payment_mode"] if "payment_mode" in row.keys() else "venue",
        "gateway_order_id": (
            row["gateway_order_id"] if "gateway_order_id" in row.keys() else None
        ),
        "gateway_payment_id": (
            row["gateway_payment_id"] if "gateway_payment_id" in row.keys() else None
        ),
        "failure_reason": (
            row["failure_reason"] if "failure_reason" in row.keys() else ""
        ),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def fetch_booking_with_relations(
    conn: sqlite3.Connection, booking_id: int
) -> Optional[dict]:
    row = conn.execute(
        """
        SELECT
            b.*,
            f.name AS facility_name,
            f.sport AS facility_sport,
            f.type AS facility_type,
            f.location AS facility_location,
            p.mode AS payment_mode,
            p.gateway_order_id AS gateway_order_id,
            p.gateway_payment_id AS gateway_payment_id,
            p.failure_reason AS failure_reason
        FROM bookings b
        JOIN facilities f ON f.id = b.facility_id
        LEFT JOIN payments p ON p.id = (
            SELECT id FROM payments WHERE booking_id = b.id ORDER BY id DESC LIMIT 1
        )
        WHERE b.id = ?
        """,
        (booking_id,),
    ).fetchone()
    return row_to_booking(row) if row else None


@app.get("/")
def home():
    return {
        "message": "Welcome to PlaySpace API",
        "status": "running",
    }


@app.get("/api/health")
def health_check():
    init_db()
    return {"status": "healthy"}


@app.get("/api/facilities")
def get_facilities(search: str = "", category: str = "All Facilities"):
    init_db()
    category_clean = category.strip()
    search_text = search.strip().lower()

    query = "SELECT * FROM facilities WHERE 1=1"
    params: list[str] = []

    if category_clean and category_clean != "All Facilities":
        query += " AND LOWER(type) = ?"
        params.append(category_clean.lower())

    if search_text:
        like_term = f"%{search_text}%"
        query += (
            " AND (LOWER(name) LIKE ? OR LOWER(sport) LIKE ? OR LOWER(location) LIKE ?)"
        )
        params.extend([like_term, like_term, like_term])

    query += " ORDER BY id ASC"

    with get_connection() as conn:
        rows = conn.execute(query, params).fetchall()
        results = [row_to_facility(conn, row) for row in rows]

    return {
        "count": len(results),
        "facilities": results,
    }


@app.get("/api/facilities/{facility_id}")
def get_facility_by_id(facility_id: int):
    init_db()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM facilities WHERE id = ?",
            (facility_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Facility not found")
        facility = row_to_facility(conn, row)

    return {"facility": facility}


@app.get("/api/facilities/{facility_id}/slots")
def get_facility_slots(
    facility_id: int,
    date_str: str = Query(..., alias="date"),
):
    init_db()
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM facilities WHERE id = ?",
            (facility_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Facility not found")
        facility = row_to_facility(conn, row)
        return generate_slots_for_facility(conn, facility, date_str)


@app.post("/api/facilities", status_code=status.HTTP_201_CREATED)
def create_facility(
    payload: FacilityPayload,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_owner(authorization)
    (
        amenities,
        rules,
        available_days,
        open_24,
        close_24,
        timings_display,
    ) = validate_facility_payload(payload)

    now = datetime.now(timezone.utc).isoformat()

    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO facilities (
                name, type, sport, location, address, price, rating,
                description, timings, opening_time, closing_time,
                available_days_json, slot_duration_minutes, booking_restrictions,
                surface, capacity, contact_phone,
                amenities_json, rules_json, owner_user_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.name.strip(),
                payload.type,
                payload.sport.strip(),
                payload.location.strip(),
                payload.address.strip(),
                payload.price,
                4.5,
                payload.description.strip(),
                timings_display,
                open_24,
                close_24,
                json.dumps(available_days),
                payload.slot_duration_minutes,
                payload.booking_restrictions.strip(),
                payload.surface.strip(),
                payload.capacity.strip(),
                payload.contact_phone.strip(),
                json.dumps(amenities),
                json.dumps(rules),
                current_user["id"],
                now,
            ),
        )
        new_id = cursor.lastrowid
        replace_facility_relations(
            conn,
            new_id,
            amenities,
            rules,
            available_days,
            open_24,
            close_24,
            payload.slot_duration_minutes,
        )
        row = conn.execute(
            "SELECT * FROM facilities WHERE id = ?",
            (new_id,),
        ).fetchone()
        conn.commit()
        facility = row_to_facility(conn, row)

    return {
        "message": "Facility registered successfully.",
        "facility": facility,
    }


@app.put("/api/facilities/{facility_id}")
def update_facility(
    facility_id: int,
    payload: FacilityPayload,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_owner(authorization)
    (
        amenities,
        rules,
        available_days,
        open_24,
        close_24,
        timings_display,
    ) = validate_facility_payload(payload)

    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id, owner_user_id FROM facilities WHERE id = ?",
            (facility_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Facility not found")
        if existing["owner_user_id"] != current_user["id"]:
            raise HTTPException(
                status_code=403,
                detail="You can only edit facilities registered by your account.",
            )

        conn.execute(
            """
            UPDATE facilities
            SET name = ?, type = ?, sport = ?, location = ?, address = ?,
                price = ?, description = ?, timings = ?, opening_time = ?,
                closing_time = ?, available_days_json = ?,
                slot_duration_minutes = ?, booking_restrictions = ?,
                surface = ?, capacity = ?, contact_phone = ?,
                amenities_json = ?, rules_json = ?
            WHERE id = ?
            """,
            (
                payload.name.strip(),
                payload.type,
                payload.sport.strip(),
                payload.location.strip(),
                payload.address.strip(),
                payload.price,
                payload.description.strip(),
                timings_display,
                open_24,
                close_24,
                json.dumps(available_days),
                payload.slot_duration_minutes,
                payload.booking_restrictions.strip(),
                payload.surface.strip(),
                payload.capacity.strip(),
                payload.contact_phone.strip(),
                json.dumps(amenities),
                json.dumps(rules),
                facility_id,
            ),
        )
        replace_facility_relations(
            conn,
            facility_id,
            amenities,
            rules,
            available_days,
            open_24,
            close_24,
            payload.slot_duration_minutes,
        )
        row = conn.execute(
            "SELECT * FROM facilities WHERE id = ?", (facility_id,)
        ).fetchone()
        conn.commit()
        facility = row_to_facility(conn, row)

    return {
        "message": "Facility updated successfully.",
        "facility": facility,
    }


@app.get("/api/owner/facilities")
def get_owner_facilities(authorization: Optional[str] = Header(default=None)):
    init_db()
    current_user = require_owner(authorization)
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM facilities WHERE owner_user_id = ? ORDER BY id DESC",
            (current_user["id"],),
        ).fetchall()
        facilities = [row_to_facility(conn, row) for row in rows]

    return {"count": len(facilities), "facilities": facilities}


@app.post("/api/bookings", status_code=status.HTTP_201_CREATED)
def create_booking(
    payload: BookingCreateRequest,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_user(authorization)

    start_24 = validate_hhmm(payload.start_time, "Start time")
    end_24 = validate_hhmm(payload.end_time, "End time")
    start_mins = time_to_minutes(start_24)
    end_mins = time_to_minutes(end_24)

    if start_mins >= end_mins:
        raise HTTPException(
            status_code=400, detail="End time must be after start time."
        )

    try:
        target_date = datetime.strptime(payload.booking_date, "%Y-%m-%d").date()
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail="Invalid booking date. Use YYYY-MM-DD."
        ) from exc

    now_local = datetime.now()
    today = now_local.date()
    if target_date < today:
        raise HTTPException(
            status_code=400, detail="Bookings cannot be made for past dates."
        )

    if target_date == today and start_mins <= (now_local.hour * 60 + now_local.minute):
        raise HTTPException(
            status_code=400, detail="Selected time slot has already passed."
        )

    if "@" not in payload.player_email:
        raise HTTPException(
            status_code=400, detail="Please enter a valid contact email."
        )

    if payload.payment_method == "online":
        key_id, key_secret = get_razorpay_credentials()
        if not key_id or not key_secret:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Online payment gateway is not configured on the server. "
                    "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET environment variables "
                    "or choose Pay at Venue."
                ),
            )

    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        fac_row = conn.execute(
            "SELECT * FROM facilities WHERE id = ?",
            (payload.facility_id,),
        ).fetchone()
        if not fac_row:
            raise HTTPException(status_code=404, detail="Facility not found.")

        facility = row_to_facility(conn, fac_row)
        day_name = target_date.strftime("%a")
        if day_name not in facility["available_days"]:
            raise HTTPException(
                status_code=400,
                detail=f"{facility['name']} is closed on {target_date.strftime('%A')}s.",
            )

        open_mins = time_to_minutes(facility["opening_time"])
        close_mins = time_to_minutes(facility["closing_time"])
        if start_mins < open_mins or end_mins > close_mins:
            raise HTTPException(
                status_code=400,
                detail=f"Selected slot must be within operating hours ({facility['timings']}).",
            )

        duration_minutes = end_mins - start_mins
        slot_step = int(facility["slot_duration_minutes"] or 60)
        if duration_minutes != slot_step:
            raise HTTPException(
                status_code=400,
                detail=f"Slot duration must match the facility slot length ({slot_step} minutes).",
            )

        existing_bookings = conn.execute(
            """
            SELECT start_time, end_time
            FROM bookings
            WHERE facility_id = ?
              AND booking_date = ?
              AND booking_status IN ('pending', 'confirmed')
            """,
            (payload.facility_id, payload.booking_date),
        ).fetchall()

        for existing in existing_bookings:
            ex_start = time_to_minutes(existing["start_time"])
            ex_end = time_to_minutes(existing["end_time"])
            if start_mins < ex_end and ex_start < end_mins:
                raise HTTPException(
                    status_code=409,
                    detail="This time slot is already booked or awaiting owner approval.",
                )

        hourly_rate = int(facility["price"])
        total_amount = round((hourly_rate * duration_minutes) / 60)
        now_utc = datetime.now(timezone.utc).isoformat()
        booking_ref = (
            f"PS-{payload.booking_date.replace('-', '')}-"
            f"{secrets.token_hex(2).upper()}"
        )

        cursor = conn.execute(
            """
            INSERT INTO bookings (
                booking_ref, facility_id, player_user_id, player_name,
                player_phone, player_email, team_size, notes,
                booking_date, start_time, end_time, duration_minutes,
                hourly_rate, total_amount, booking_status, owner_notes,
                payment_method, payment_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', ?, 'pending', ?, ?)
            """,
            (
                booking_ref,
                payload.facility_id,
                current_user["id"],
                payload.player_name.strip(),
                payload.player_phone.strip(),
                payload.player_email.strip().lower(),
                payload.team_size,
                payload.notes.strip(),
                payload.booking_date,
                start_24,
                end_24,
                duration_minutes,
                hourly_rate,
                total_amount,
                payload.payment_method,
                now_utc,
                now_utc,
            ),
        )
        booking_id = cursor.lastrowid

        gateway_provider = (
            "venue" if payload.payment_method == "pay_at_venue" else "razorpay"
        )
        mode = "venue" if payload.payment_method == "pay_at_venue" else "razorpay"
        conn.execute(
            """
            INSERT INTO payments (
                booking_id, payment_method, gateway_provider, payment_status,
                amount_inr, amount_paise, mode, created_at
            ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)
            """,
            (
                booking_id,
                payload.payment_method,
                gateway_provider,
                total_amount,
                total_amount * 100,
                mode,
                now_utc,
            ),
        )
        conn.commit()
        booking = fetch_booking_with_relations(conn, booking_id)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    return {
        "message": "Booking request submitted successfully.",
        "booking": booking,
    }


@app.get("/api/bookings/my")
def get_my_bookings(authorization: Optional[str] = Header(default=None)):
    init_db()
    current_user = require_user(authorization)

    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                b.*,
                f.name AS facility_name,
                f.sport AS facility_sport,
                f.type AS facility_type,
                f.location AS facility_location,
                p.mode AS payment_mode,
                p.gateway_order_id AS gateway_order_id,
                p.gateway_payment_id AS gateway_payment_id,
                p.failure_reason AS failure_reason
            FROM bookings b
            JOIN facilities f ON f.id = b.facility_id
            LEFT JOIN payments p ON p.id = (
                SELECT id FROM payments WHERE booking_id = b.id ORDER BY id DESC LIMIT 1
            )
            WHERE b.player_user_id = ?
            ORDER BY b.id DESC
            """,
            (current_user["id"],),
        ).fetchall()
        bookings = [row_to_booking(row) for row in rows]

    return {"count": len(bookings), "bookings": bookings}


@app.patch("/api/bookings/{booking_id}/cancel")
def cancel_my_booking(
    booking_id: int,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_user(authorization)

    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM bookings WHERE id = ?",
            (booking_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Booking not found.")
        if row["player_user_id"] != current_user["id"]:
            raise HTTPException(
                status_code=403,
                detail="You can only cancel your own bookings.",
            )
        if row["booking_status"] in ("rejected", "cancelled"):
            raise HTTPException(
                status_code=400,
                detail=f"Booking is already {row['booking_status']}.",
            )

        now_utc = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "UPDATE bookings SET booking_status = 'cancelled', updated_at = ? WHERE id = ?",
            (now_utc, booking_id),
        )
        conn.commit()
        booking = fetch_booking_with_relations(conn, booking_id)

    return {"message": "Booking cancelled.", "booking": booking}


@app.get("/api/owner/bookings")
def get_owner_bookings(
    status_filter: str = Query(default="all", alias="status"),
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_owner(authorization)

    query = """
        SELECT
            b.*,
            f.name AS facility_name,
            f.sport AS facility_sport,
            f.type AS facility_type,
            f.location AS facility_location,
            p.mode AS payment_mode,
            p.gateway_order_id AS gateway_order_id,
            p.gateway_payment_id AS gateway_payment_id,
            p.failure_reason AS failure_reason
        FROM bookings b
        JOIN facilities f ON f.id = b.facility_id
        LEFT JOIN payments p ON p.id = (
            SELECT id FROM payments WHERE booking_id = b.id ORDER BY id DESC LIMIT 1
        )
        WHERE f.owner_user_id = ?
    """
    params: list = [current_user["id"]]

    cleaned_status = status_filter.strip().lower()
    if cleaned_status and cleaned_status != "all":
        query += " AND b.booking_status = ?"
        params.append(cleaned_status)

    query += " ORDER BY b.id DESC"

    with get_connection() as conn:
        rows = conn.execute(query, params).fetchall()
        bookings = [row_to_booking(row) for row in rows]

    return {"count": len(bookings), "bookings": bookings}


@app.patch("/api/owner/bookings/{booking_id}/status")
def update_owner_booking_status(
    booking_id: int,
    payload: OwnerBookingStatusRequest,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_owner(authorization)

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT b.*, f.owner_user_id
            FROM bookings b
            JOIN facilities f ON f.id = b.facility_id
            WHERE b.id = ?
            """,
            (booking_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Booking not found.")
        if row["owner_user_id"] != current_user["id"]:
            raise HTTPException(
                status_code=403,
                detail="You can only manage bookings for your own facilities.",
            )

        current_status = row["booking_status"]
        allowed_transitions = {
            "pending": {"confirmed", "rejected", "cancelled"},
            "confirmed": {"cancelled"},
        }
        if payload.status not in allowed_transitions.get(current_status, set()):
            raise HTTPException(
                status_code=400,
                detail=f"Cannot change booking from '{current_status}' to '{payload.status}'.",
            )

        now_utc = datetime.now(timezone.utc).isoformat()
        conn.execute(
            """
            UPDATE bookings
            SET booking_status = ?, owner_notes = ?, updated_at = ?
            WHERE id = ?
            """,
            (payload.status, payload.owner_notes.strip(), now_utc, booking_id),
        )
        conn.commit()
        booking = fetch_booking_with_relations(conn, booking_id)

    return {
        "message": f"Booking {payload.status}.",
        "booking": booking,
    }


@app.patch("/api/owner/bookings/{booking_id}/payment")
def mark_venue_payment_received(
    booking_id: int,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_owner(authorization)

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT b.*, f.owner_user_id
            FROM bookings b
            JOIN facilities f ON f.id = b.facility_id
            WHERE b.id = ?
            """,
            (booking_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Booking not found.")
        if row["owner_user_id"] != current_user["id"]:
            raise HTTPException(
                status_code=403,
                detail="You can only update payments for your own facilities.",
            )
        if row["booking_status"] in ("rejected", "cancelled"):
            raise HTTPException(
                status_code=400,
                detail="Cannot mark payment received for a rejected or cancelled booking.",
            )

        now_utc = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "UPDATE bookings SET payment_status = 'completed', updated_at = ? WHERE id = ?",
            (now_utc, booking_id),
        )
        conn.execute(
            """
            UPDATE payments
            SET payment_status = 'completed', verified_at = ?
            WHERE booking_id = ?
            """,
            (now_utc, booking_id),
        )
        conn.commit()
        booking = fetch_booking_with_relations(conn, booking_id)

    return {
        "message": "Venue payment marked as received.",
        "booking": booking,
    }


def extract_ml_feature_rows(
    conn: sqlite3.Connection, owner_user_id: Optional[int] = None
) -> list[dict]:
    query = """
        SELECT
            b.id AS booking_id,
            b.facility_id,
            f.name AS facility_name,
            f.type AS facility_type,
            f.sport,
            f.location,
            b.booking_date,
            b.start_time,
            b.end_time,
            b.duration_minutes,
            b.hourly_rate,
            b.total_amount,
            b.team_size,
            b.booking_status,
            b.payment_method,
            b.payment_status,
            b.created_at
        FROM bookings b
        JOIN facilities f ON f.id = b.facility_id
    """
    params: list = []
    if owner_user_id is not None:
        query += " WHERE f.owner_user_id = ?"
        params.append(owner_user_id)
    query += " ORDER BY b.booking_date ASC, b.start_time ASC"

    rows = conn.execute(query, params).fetchall()
    features: list[dict] = []
    for r in rows:
        try:
            dt = datetime.strptime(r["booking_date"], "%Y-%m-%d").date()
            day_of_week = dt.strftime("%a")
            is_weekend = 1 if day_of_week in ("Sat", "Sun") else 0
        except ValueError:
            day_of_week = "Unknown"
            is_weekend = 0

        hour_of_day = int(r["start_time"].split(":")[0]) if ":" in r["start_time"] else 0

        features.append(
            {
                "booking_id": r["booking_id"],
                "facility_id": r["facility_id"],
                "facility_name": r["facility_name"],
                "facility_type": r["facility_type"],
                "sport": r["sport"],
                "location": r["location"],
                "booking_date": r["booking_date"],
                "day_of_week": day_of_week,
                "is_weekend": is_weekend,
                "start_time": r["start_time"],
                "hour_of_day": hour_of_day,
                "duration_minutes": r["duration_minutes"],
                "hourly_rate": r["hourly_rate"],
                "total_amount": r["total_amount"],
                "team_size": r["team_size"],
                "booking_status": r["booking_status"],
                "payment_method": r["payment_method"],
                "payment_status": r["payment_status"],
                "created_at": r["created_at"],
            }
        )
    return features


@app.get("/api/owner/analytics")
def get_owner_analytics(authorization: Optional[str] = Header(default=None)):
    init_db()
    current_user = require_owner(authorization)

    with get_connection() as conn:
        facilities_rows = conn.execute(
            "SELECT * FROM facilities WHERE owner_user_id = ? ORDER BY id ASC",
            (current_user["id"],),
        ).fetchall()

        owner_bookings = conn.execute(
            """
            SELECT b.*, f.name AS facility_name, f.sport AS facility_sport
            FROM bookings b
            JOIN facilities f ON f.id = b.facility_id
            WHERE f.owner_user_id = ?
            ORDER BY b.booking_date ASC, b.start_time ASC
            """,
            (current_user["id"],),
        ).fetchall()

        total_platform_bookings = conn.execute(
            "SELECT COUNT(*) FROM bookings"
        ).fetchone()[0]

    confirmed = sum(1 for b in owner_bookings if b["booking_status"] == "confirmed")
    pending = sum(1 for b in owner_bookings if b["booking_status"] == "pending")
    rejected = sum(1 for b in owner_bookings if b["booking_status"] == "rejected")
    cancelled = sum(1 for b in owner_bookings if b["booking_status"] == "cancelled")

    collected_revenue = sum(
        b["total_amount"]
        for b in owner_bookings
        if b["payment_status"] == "completed"
        and b["booking_status"] not in ("rejected", "cancelled")
    )
    pending_revenue = sum(
        b["total_amount"]
        for b in owner_bookings
        if b["payment_status"] == "pending"
        and b["booking_status"] in ("pending", "confirmed")
    )
    online_count = sum(1 for b in owner_bookings if b["payment_method"] == "online")
    venue_count = sum(1 for b in owner_bookings if b["payment_method"] == "pay_at_venue")

    by_facility = []
    for fac in facilities_rows:
        fac_bookings = [b for b in owner_bookings if b["facility_id"] == fac["id"]]
        fac_confirmed = sum(
            1 for b in fac_bookings if b["booking_status"] == "confirmed"
        )
        fac_revenue = sum(
            b["total_amount"]
            for b in fac_bookings
            if b["payment_status"] == "completed"
            and b["booking_status"] not in ("rejected", "cancelled")
        )
        by_facility.append(
            {
                "facility_id": fac["id"],
                "facility_name": fac["name"],
                "sport": fac["sport"],
                "total_bookings": len(fac_bookings),
                "confirmed_bookings": fac_confirmed,
                "collected_revenue_inr": fac_revenue,
            }
        )

    day_counts = {d: 0 for d in ALL_DAYS}
    hour_counts: dict[str, int] = {}
    for b in owner_bookings:
        if b["booking_status"] in ("pending", "confirmed"):
            try:
                day_key = datetime.strptime(b["booking_date"], "%Y-%m-%d").strftime("%a")
                if day_key in day_counts:
                    day_counts[day_key] += 1
            except ValueError:
                pass
            hour_label = b["start_time"]
            hour_counts[hour_label] = hour_counts.get(hour_label, 0) + 1

    by_day_of_week = [
        {"day": d, "bookings": day_counts[d]} for d in ALL_DAYS
    ]
    by_hour = [
        {"time": hr, "bookings": hour_counts[hr]}
        for hr in sorted(hour_counts.keys())
    ]

    return {
        "summary": {
            "total_facilities": len(facilities_rows),
            "total_bookings": len(owner_bookings),
            "confirmed_bookings": confirmed,
            "pending_bookings": pending,
            "rejected_bookings": rejected,
            "cancelled_bookings": cancelled,
            "collected_revenue_inr": collected_revenue,
            "pending_revenue_inr": pending_revenue,
            "online_payments_count": online_count,
            "venue_payments_count": venue_count,
        },
        "by_facility": by_facility,
        "by_day_of_week": by_day_of_week,
        "by_hour": by_hour,
        "ml_readiness": {
            "owner_booking_rows": len(owner_bookings),
            "platform_booking_rows": total_platform_bookings,
            "dataset_endpoint": "/api/owner/analytics/dataset",
            "model_status": "Ready for AI/ML Phase Integration",
            "feature_columns": [
                "facility_id",
                "facility_type",
                "sport",
                "location",
                "day_of_week",
                "is_weekend",
                "hour_of_day",
                "duration_minutes",
                "hourly_rate",
                "team_size",
                "payment_method",
                "booking_status",
            ],
        },
    }


@app.get("/api/owner/analytics/dataset")
def get_owner_ml_dataset(authorization: Optional[str] = Header(default=None)):
    init_db()
    current_user = require_owner(authorization)
    with get_connection() as conn:
        records = extract_ml_feature_rows(conn, owner_user_id=current_user["id"])

    return {
        "count": len(records),
        "records": records,
    }


def _format_ml_status_response(artifact: dict) -> dict:
    with get_connection() as conn:
        live_total = conn.execute("SELECT COUNT(*) FROM bookings").fetchone()[0]
        live_confirmed = conn.execute(
            "SELECT COUNT(*) FROM bookings WHERE booking_status = 'confirmed'"
        ).fetchone()[0]

    trained_live_total = (
        artifact.get("dataset_summary", {})
        .get("raw_records", {})
        .get("actual_live_total", 0)
    )
    return {
        "status": artifact.get("status"),
        "evaluation_status": artifact.get("evaluation_status"),
        "algorithm": artifact.get("algorithm"),
        "trained_at": artifact.get("trained_at"),
        "dataset_summary": artifact.get("dataset_summary"),
        "split": artifact.get("split"),
        "metrics": artifact.get("metrics"),
        "message": artifact.get("message", ""),
        "current_live_bookings": live_total,
        "current_live_confirmed": live_confirmed,
        "new_bookings_since_training": max(0, live_total - trained_live_total),
    }


@app.get("/api/owner/ml/status")
def get_ml_model_status(authorization: Optional[str] = Header(default=None)):
    init_db()
    require_owner(authorization)
    artifact = load_or_train_artifact(DB_PATH)
    return _format_ml_status_response(artifact)


@app.get("/api/owner/ml/forecast")
def get_ml_demand_forecast(
    facility_id: Optional[int] = Query(default=None),
    days: int = Query(default=7, ge=1, le=14),
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_owner(authorization)
    artifact = load_or_train_artifact(DB_PATH)
    if artifact.get("pipeline") is None:
        raise HTTPException(
            status_code=503,
            detail=artifact.get("message", "ML model is not trained yet."),
        )

    with get_connection() as conn:
        owner_rows = conn.execute(
            "SELECT * FROM facilities WHERE owner_user_id = ? ORDER BY id ASC",
            (current_user["id"],),
        ).fetchall()
        all_rows = conn.execute(
            "SELECT * FROM facilities ORDER BY id ASC"
        ).fetchall()
        owner_facilities = [row_to_facility(conn, r) for r in owner_rows]
        all_facilities = [row_to_facility(conn, r) for r in all_rows]

    if facility_id is not None:
        match = [f for f in all_facilities if f["id"] == facility_id]
        if not match:
            raise HTTPException(status_code=404, detail="Facility not found.")
        if (
            match[0]["owner_user_id"] is not None
            and match[0]["owner_user_id"] != current_user["id"]
        ):
            raise HTTPException(
                status_code=403,
                detail="You can only view facility forecasts for your own facilities.",
            )
        target_pool = match
        scope_label = match[0]["name"]
    else:
        if owner_facilities:
            target_pool = owner_facilities
            scope_label = "All Owned Facilities"
        else:
            target_pool = [f for f in all_facilities if f["owner_user_id"] is None]
            scope_label = "Platform Sample Facilities"

    return generate_forecast_bundle(
        artifact=artifact,
        facilities=target_pool,
        all_platform_facilities=all_facilities,
        target_facility_id=facility_id,
        days=days,
        scope_label=scope_label,
    )


@app.post("/api/owner/ml/predict")
def predict_custom_demand(
    payload: DemandPredictionRequest,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_owner(authorization)

    try:
        datetime.strptime(payload.booking_date, "%Y-%m-%d")
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail="Invalid booking_date. Use YYYY-MM-DD."
        ) from exc

    hhmm = validate_hhmm(payload.start_time, "Start time")

    with get_connection() as conn:
        fac_row = conn.execute(
            "SELECT * FROM facilities WHERE id = ?",
            (payload.facility_id,),
        ).fetchone()
        if not fac_row:
            raise HTTPException(status_code=404, detail="Facility not found.")
        facility = row_to_facility(conn, fac_row)

    if (
        facility["owner_user_id"] is not None
        and facility["owner_user_id"] != current_user["id"]
    ):
        raise HTTPException(
            status_code=403,
            detail="You can only run demand predictions for your own or public sample facilities.",
        )

    artifact = load_or_train_artifact(DB_PATH)
    if artifact.get("pipeline") is None:
        raise HTTPException(
            status_code=503,
            detail=artifact.get("message", "ML model is not trained yet."),
        )

    return predict_facility_slot(
        artifact=artifact,
        facility=facility,
        booking_date_str=payload.booking_date,
        start_time_str=hhmm,
    )


@app.post("/api/owner/ml/retrain")
def retrain_ml_model(authorization: Optional[str] = Header(default=None)):
    init_db()
    require_owner(authorization)
    artifact = train_and_evaluate(DB_PATH)
    return _format_ml_status_response(artifact)


@app.get("/api/payments/config")
def get_payment_config():
    key_id, key_secret = get_razorpay_credentials()
    enabled = bool(key_id and key_secret)
    return {
        "online_payment_enabled": enabled,
        "provider": "razorpay",
        "message": (
            ""
            if enabled
            else "Razorpay API credentials (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured on the backend. Online checkout is disabled."
        ),
    }


@app.post("/api/payments/create-order")
def create_payment_order(
    payload: CreatePaymentOrderRequest,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_user(authorization)

    razorpay_key_id, razorpay_key_secret = get_razorpay_credentials()
    if not razorpay_key_id or not razorpay_key_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Razorpay gateway credentials are not configured. "
                "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET environment variables."
            ),
        )

    with get_connection() as conn:
        booking = conn.execute(
            "SELECT * FROM bookings WHERE id = ?",
            (payload.booking_id,),
        ).fetchone()
        if not booking:
            raise HTTPException(status_code=404, detail="Booking not found.")
        if booking["player_user_id"] != current_user["id"]:
            raise HTTPException(
                status_code=403,
                detail="You can only initiate payment for your own booking.",
            )
        if booking["payment_method"] != "online":
            raise HTTPException(
                status_code=400,
                detail="This booking is configured for Pay at Venue.",
            )
        if booking["booking_status"] in ("rejected", "cancelled"):
            raise HTTPException(
                status_code=400,
                detail="Cannot initiate payment for a rejected or cancelled booking.",
            )
        if booking["payment_status"] == "completed":
            raise HTTPException(
                status_code=400, detail="Payment for this booking is already completed."
            )

        amount_inr = int(booking["total_amount"])
        if amount_inr <= 0:
            raise HTTPException(
                status_code=400,
                detail="Online payment is only required for bookings with an amount above ₹0.",
            )

        amount_paise = amount_inr * 100
        auth_bytes = f"{razorpay_key_id}:{razorpay_key_secret}".encode("utf-8")
        auth_header = f"Basic {b64encode(auth_bytes).decode('ascii')}"
        order_req_body = json.dumps(
            {
                "amount": amount_paise,
                "currency": "INR",
                "receipt": booking["booking_ref"],
                "notes": {
                    "booking_id": str(booking["id"]),
                    "booking_ref": booking["booking_ref"],
                    "facility_id": str(booking["facility_id"]),
                },
            }
        ).encode("utf-8")

        req = urllib_request.Request(
            "https://api.razorpay.com/v1/orders",
            data=order_req_body,
            headers={
                "Authorization": auth_header,
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib_request.urlopen(req, timeout=15) as resp:
                order_data = json.loads(resp.read().decode("utf-8"))
        except urllib_error.HTTPError as exc:
            err_detail = "Razorpay rejected order creation."
            try:
                err_body = json.loads(exc.read().decode("utf-8"))
                desc = err_body.get("error", {}).get("description")
                if desc:
                    err_detail = f"Razorpay error: {desc}"
            except Exception:
                pass
            raise HTTPException(status_code=502, detail=err_detail) from exc
        except urllib_error.URLError as exc:
            raise HTTPException(
                status_code=502,
                detail="Unable to reach Razorpay Orders API. Please check network connectivity.",
            ) from exc

        order_id = order_data.get("id")
        if not order_id:
            raise HTTPException(
                status_code=502,
                detail="Razorpay did not return a valid order ID.",
            )

        conn.execute(
            """
            UPDATE payments
            SET gateway_provider = 'razorpay',
                gateway_order_id = ?,
                gateway_payment_id = NULL,
                gateway_signature = NULL,
                failure_reason = '',
                mode = 'razorpay',
                payment_status = 'pending'
            WHERE booking_id = ?
            """,
            (order_id, booking["id"]),
        )
        conn.execute(
            "UPDATE bookings SET payment_status = 'pending', updated_at = ? WHERE id = ?",
            (datetime.now(timezone.utc).isoformat(), booking["id"]),
        )
        conn.commit()

    return {
        "key_id": razorpay_key_id,
        "order_id": order_id,
        "amount": amount_paise,
        "amount_inr": amount_inr,
        "currency": "INR",
        "booking_ref": booking["booking_ref"],
    }


@app.post("/api/payments/verify")
def verify_payment(
    payload: VerifyPaymentRequest,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_user(authorization)

    _, razorpay_key_secret = get_razorpay_credentials()
    if not razorpay_key_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Razorpay gateway secret is not configured on the server.",
        )

    with get_connection() as conn:
        booking = conn.execute(
            "SELECT * FROM bookings WHERE id = ?",
            (payload.booking_id,),
        ).fetchone()
        if not booking:
            raise HTTPException(status_code=404, detail="Booking not found.")
        if booking["player_user_id"] != current_user["id"]:
            raise HTTPException(
                status_code=403,
                detail="You can only verify payment for your own booking.",
            )

        payment = conn.execute(
            "SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1",
            (booking["id"],),
        ).fetchone()
        if not payment or not payment["gateway_order_id"]:
            raise HTTPException(
                status_code=400,
                detail="No Razorpay order found for this booking.",
            )

        stored_order_id = payment["gateway_order_id"]
        if stored_order_id != payload.razorpay_order_id:
            raise HTTPException(
                status_code=400,
                detail="Payment order ID mismatch against stored server order.",
            )

        now_utc = datetime.now(timezone.utc).isoformat()
        expected_sig = hmac.new(
            razorpay_key_secret.encode("utf-8"),
            f"{stored_order_id}|{payload.razorpay_payment_id}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(expected_sig, payload.razorpay_signature):
            conn.execute(
                """
                UPDATE payments
                SET payment_status = 'failed',
                    gateway_payment_id = ?,
                    failure_reason = 'Signature verification failed'
                WHERE id = ?
                """,
                (payload.razorpay_payment_id, payment["id"]),
            )
            conn.execute(
                "UPDATE bookings SET payment_status = 'failed', updated_at = ? WHERE id = ?",
                (now_utc, booking["id"]),
            )
            conn.commit()
            raise HTTPException(
                status_code=400,
                detail="Razorpay payment signature verification failed.",
            )

        conn.execute(
            """
            UPDATE payments
            SET payment_status = 'completed',
                gateway_payment_id = ?,
                gateway_signature = ?,
                failure_reason = '',
                verified_at = ?
            WHERE id = ?
            """,
            (
                payload.razorpay_payment_id,
                payload.razorpay_signature,
                now_utc,
                payment["id"],
            ),
        )
        conn.execute(
            "UPDATE bookings SET payment_status = 'completed', updated_at = ? WHERE id = ?",
            (now_utc, booking["id"]),
        )
        conn.commit()
        updated_booking = fetch_booking_with_relations(conn, booking["id"])

    return {
        "message": "Razorpay payment verified and recorded successfully.",
        "booking": updated_booking,
    }


@app.post("/api/payments/record-failure")
def record_payment_failure(
    payload: RecordPaymentFailureRequest,
    authorization: Optional[str] = Header(default=None),
):
    init_db()
    current_user = require_user(authorization)

    with get_connection() as conn:
        booking = conn.execute(
            "SELECT * FROM bookings WHERE id = ?",
            (payload.booking_id,),
        ).fetchone()
        if not booking:
            raise HTTPException(status_code=404, detail="Booking not found.")
        if booking["player_user_id"] != current_user["id"]:
            raise HTTPException(
                status_code=403,
                detail="You can only update payment status for your own booking.",
            )

        payment = conn.execute(
            "SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1",
            (booking["id"],),
        ).fetchone()
        if not payment or payment["gateway_order_id"] != payload.razorpay_order_id:
            raise HTTPException(
                status_code=400,
                detail="Payment order ID mismatch.",
            )
        if payment["payment_status"] == "completed":
            raise HTTPException(
                status_code=400,
                detail="Completed payment cannot be marked as failed.",
            )

        reason = payload.error_description.strip() or payload.error_code.strip() or "Payment failed at Razorpay Checkout."
        now_utc = datetime.now(timezone.utc).isoformat()
        conn.execute(
            """
            UPDATE payments
            SET payment_status = 'failed',
                gateway_payment_id = COALESCE(?, gateway_payment_id),
                failure_reason = ?
            WHERE id = ?
            """,
            (payload.razorpay_payment_id, reason, payment["id"]),
        )
        conn.execute(
            "UPDATE bookings SET payment_status = 'failed', updated_at = ? WHERE id = ?",
            (now_utc, booking["id"]),
        )
        conn.commit()
        updated_booking = fetch_booking_with_relations(conn, booking["id"])

    return {
        "message": "Payment failure recorded.",
        "booking": updated_booking,
    }


@app.post("/api/auth/signup", status_code=status.HTTP_201_CREATED)
def signup(payload: SignUpRequest):
    init_db()
    clean_email = payload.email.strip().lower()
    clean_name = payload.full_name.strip()

    if "@" not in clean_email or "." not in clean_email.split("@")[-1]:
        raise HTTPException(
            status_code=400, detail="Please enter a valid email address."
        )

    if len(clean_name) < 2:
        raise HTTPException(
            status_code=400,
            detail="Full name must be at least 2 characters.",
        )

    salt, password_hash = hash_password(payload.password)
    now = datetime.now(timezone.utc).isoformat()

    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id FROM users WHERE email = ?",
            (clean_email,),
        ).fetchone()

        if existing:
            raise HTTPException(
                status_code=409,
                detail="An account with this email already exists.",
            )

        cursor = conn.execute(
            """
            INSERT INTO users (
                full_name, email, role, password_salt, password_hash, created_at
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (clean_name, clean_email, payload.role, salt, password_hash, now),
        )
        user_id = cursor.lastrowid

        token = secrets.token_urlsafe(32)
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
            (token, user_id, now),
        )
        conn.commit()

    return {
        "message": "Account created successfully.",
        "token": token,
        "user": {
            "id": user_id,
            "full_name": clean_name,
            "email": clean_email,
            "role": payload.role,
        },
    }


@app.post("/api/auth/login")
def login(payload: LoginRequest):
    init_db()
    clean_email = payload.email.strip().lower()

    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE email = ?",
            (clean_email,),
        ).fetchone()

        if not row or not verify_password(
            payload.password, row["password_salt"], row["password_hash"]
        ):
            raise HTTPException(
                status_code=401,
                detail="Invalid email or password.",
            )

        token = secrets.token_urlsafe(32)
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
            (token, row["id"], now),
        )
        conn.commit()

    return {
        "message": "Logged in successfully.",
        "token": token,
        "user": {
            "id": row["id"],
            "full_name": row["full_name"],
            "email": row["email"],
            "role": row["role"],
        },
    }


@app.get("/api/auth/me")
def get_current_user(authorization: Optional[str] = Header(default=None)):
    init_db()
    user = get_user_from_token(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    return {"user": user}


@app.post("/api/auth/logout")
def logout(authorization: Optional[str] = Header(default=None)):
    init_db()
    if authorization and authorization.startswith("Bearer "):
        token = authorization.removeprefix("Bearer ").strip()
        if token:
            with get_connection() as conn:
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                conn.commit()

    return {"message": "Logged out successfully."}
