"""Account scoped Excel backups. Imports add new banks, plans, and notes atomically."""
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal
from io import BytesIO
import json
from math import isfinite
from uuid import uuid4
from zipfile import BadZipFile

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from openpyxl import Workbook, load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.money import from_minor_units, to_minor_units
from app.db.session import get_db
from app.domain.category_names import canonical_category
from app.domain.piggy_banks import NAME_PATTERN
from app.domain.transfer_links import legacy_transfer_pairs
from app.models.category import Category
from app.models.piggy_bank import PiggyBank
from app.models.planning import FinanceNote, MonthlyPlan, PlanAllocation, GoalChange, SavingsGoal
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.planning import HUNDRED, SHARE_TOLERANCE, clean_categories, convert_period_amount

router = APIRouter()
BANK_HEADERS = ("bank_id", "name", "currency")
TX_HEADERS = (
    "entry_id", "bank_id", "amount", "type", "category", "description", "date", "transaction_id",
    "original_amount", "original_currency",
)
# Before cross-currency entries (revision 0008) the sheet had no original_* columns.
PRE_FX_TX_HEADERS = TX_HEADERS[:8]
OLD_TX_HEADERS = ("transaction_id", "bank_id", "amount", "type", "category", "description", "date", "transfer_group_id")
CATEGORY_HEADERS = ("name", "counts_in_totals")
# Before revision 0018 every category counted as income and spending.
ALL_COUNTED_CATEGORY_HEADERS = CATEGORY_HEADERS[:1]
PLAN_HEADERS = ("plan_id", "name", "period", "start_date", "income_mode", "manual_income", "is_active",
                "income_categories_json")
# Before revision 0014 plans always counted all income.
ALL_INCOME_PLAN_HEADERS = PLAN_HEADERS[:-1]
PLAN_ITEM_HEADERS = (
    "plan_id",
    "sort_order",
    "name",
    "kind",
    "period",
    "percentage",
    "amount",
    "categories_json",
    "piggy_bank_ids_json",
    "goal_ids_json",
    "limit",
)
# Before revision 0017 items had no limit.
PRE_LIMIT_PLAN_ITEM_HEADERS = PLAN_ITEM_HEADERS[:-1]
# Before goals (revision 0013) the last column was named after pockets.
PRE_GOAL_PLAN_ITEM_HEADERS = PRE_LIMIT_PLAN_ITEM_HEADERS[:-1] + ("pocket_ids_json",)
GOAL_HEADERS = ("goal_id", "name", "currency", "starting_amount", "target")
GOAL_CHANGE_HEADERS = ("goal_id", "day", "amount")
# Goals used to be pockets inside one PiggyBank; their sheets still import.
POCKET_HEADERS = ("pocket_id", "bank_id", "name", "starting_amount", "goal")
POCKET_CHANGE_HEADERS = ("pocket_id", "day", "amount")
NOTE_HEADERS = ("note_id", "title", "content", "is_pinned")

VALID_PERIODS = {"daily", "weekly", "monthly", "yearly"}
VALID_INCOME_MODES = {"actual", "manual"}
VALID_ALLOCATION_KINDS = {"cap", "target", "goal"}

MAX_BYTES = 10 * 1024 * 1024
MAX_ROWS = 100_000


def _text_cell(sheet, row, column, value):
    cell = sheet.cell(row, column, value)
    # User text beginning with '=' must stay data, never an Excel formula.
    cell.data_type = "s"


def _legacy_transfer_groups(transactions, banks):
    """Pair only unambiguous transfers made before transfer_group_id existed."""
    pairs = legacy_transfer_pairs(transactions, banks)
    result = {}
    for debit_id, credit_id in pairs.items():
        if debit_id not in result:
            group = str(uuid4())
            result[debit_id] = group
            result[credit_id] = group
    return result


@router.get("/export")
def export_account(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    banks = db.query(PiggyBank).filter(PiggyBank.user_id == current_user.id).order_by(PiggyBank.id).all()
    bank_id_set = {bank.id for bank in banks}
    transactions = (
        db.query(Transaction).join(PiggyBank)
        .filter(PiggyBank.user_id == current_user.id)
        .order_by(Transaction.id).all()
    )
    categories = db.query(Category).filter(Category.user_id == current_user.id).order_by(Category.name).all()
    plans = db.query(MonthlyPlan).filter(MonthlyPlan.user_id == current_user.id).order_by(MonthlyPlan.id).all()
    notes = db.query(FinanceNote).filter(FinanceNote.user_id == current_user.id).order_by(FinanceNote.id).all()
    goals = (
        db.query(SavingsGoal).filter(SavingsGoal.user_id == current_user.id).order_by(SavingsGoal.id).all()
    )
    goal_id_set = {goal.id for goal in goals}
    legacy_groups = _legacy_transfer_groups(transactions, banks)

    workbook = Workbook()
    bank_sheet = workbook.active
    bank_sheet.title = "Piggy Banks"
    bank_sheet.append(BANK_HEADERS)
    bank_sheet.freeze_panes = "A2"
    for bank in banks:
        row = bank_sheet.max_row + 1
        bank_sheet.cell(row, 1, bank.id)
        _text_cell(bank_sheet, row, 2, bank.name)
        _text_cell(bank_sheet, row, 3, bank.currency)

    tx_sheet = workbook.create_sheet("Transactions")
    tx_sheet.append(TX_HEADERS)
    tx_sheet.freeze_panes = "A2"
    for tx in transactions:
        row = tx_sheet.max_row + 1
        tx_sheet.cell(row, 1, tx.id)
        tx_sheet.cell(row, 2, tx.piggy_bank_id)
        tx_sheet.cell(row, 3, tx.amount)
        _text_cell(tx_sheet, row, 4, tx.type)
        if tx.category is not None:
            _text_cell(tx_sheet, row, 5, tx.category)
        if tx.description is not None:
            _text_cell(tx_sheet, row, 6, tx.description)
        # Excel does not support timezone aware datetime cells.
        tx_sheet.cell(row, 7, tx.date.isoformat())
        logical_id = tx.transfer_group_id or legacy_groups.get(tx.id) or f"entry:{tx.id}"
        _text_cell(tx_sheet, row, 8, logical_id)
        if tx.original_amount_minor is not None:
            tx_sheet.cell(row, 9, tx.original_amount)
            _text_cell(tx_sheet, row, 10, tx.original_currency)

    category_sheet = workbook.create_sheet("Categories")
    category_sheet.append(CATEGORY_HEADERS)
    for category in categories:
        row = category_sheet.max_row + 1
        _text_cell(category_sheet, row, 1, category.name)
        category_sheet.cell(row, 2, category.counts_in_totals)

    goal_sheet = workbook.create_sheet("Goals")
    goal_sheet.append(GOAL_HEADERS)
    goal_sheet.freeze_panes = "A2"
    change_sheet = workbook.create_sheet("Goal Changes")
    change_sheet.append(GOAL_CHANGE_HEADERS)
    change_sheet.freeze_panes = "A2"
    for goal in goals:
        row = goal_sheet.max_row + 1
        goal_sheet.cell(row, 1, goal.id)
        _text_cell(goal_sheet, row, 2, goal.name)
        _text_cell(goal_sheet, row, 3, goal.currency)
        goal_sheet.cell(row, 4, from_minor_units(goal.initial_minor))
        if goal.target_minor is not None:
            goal_sheet.cell(row, 5, from_minor_units(goal.target_minor))
        for change in goal.changes:
            row = change_sheet.max_row + 1
            change_sheet.cell(row, 1, goal.id)
            _text_cell(change_sheet, row, 2, change.day.isoformat())
            change_sheet.cell(row, 3, from_minor_units(change.amount_minor))

    plan_sheet = workbook.create_sheet("Financial Plans")
    plan_sheet.append(PLAN_HEADERS)
    plan_sheet.freeze_panes = "A2"
    for plan in plans:
        row = plan_sheet.max_row + 1
        plan_sheet.cell(row, 1, plan.id)
        _text_cell(plan_sheet, row, 2, plan.name)
        _text_cell(plan_sheet, row, 3, plan.period)
        _text_cell(plan_sheet, row, 4, plan.start_date.isoformat())
        _text_cell(plan_sheet, row, 5, plan.income_mode)
        if plan.manual_income_minor is not None:
            plan_sheet.cell(row, 6, from_minor_units(plan.manual_income_minor))
        plan_sheet.cell(row, 7, bool(plan.is_active))
        _text_cell(plan_sheet, row, 8, plan.income_categories_json or "[]")

    plan_item_sheet = workbook.create_sheet("Plan Items")
    plan_item_sheet.append(PLAN_ITEM_HEADERS)
    plan_item_sheet.freeze_panes = "A2"
    for plan in plans:
        for item in plan.allocations:
            row = plan_item_sheet.max_row + 1
            piggy_bank_ids = [
                bank_id for bank_id in json.loads(item.piggy_bank_ids_json or "[]") if bank_id in bank_id_set
            ]
            plan_item_sheet.cell(row, 1, plan.id)
            plan_item_sheet.cell(row, 2, item.sort_order)
            _text_cell(plan_item_sheet, row, 3, item.name)
            _text_cell(plan_item_sheet, row, 4, item.kind)
            _text_cell(plan_item_sheet, row, 5, item.period)
            if item.percentage is not None:
                plan_item_sheet.cell(row, 6, float(item.percentage))
            if item.amount_minor is not None:
                plan_item_sheet.cell(row, 7, from_minor_units(item.amount_minor))
            _text_cell(plan_item_sheet, row, 8, item.categories_json or "[]")
            _text_cell(plan_item_sheet, row, 9, json.dumps(piggy_bank_ids))
            goal_ids = [
                goal_id for goal_id in json.loads(item.goal_ids_json or "[]") if goal_id in goal_id_set
            ]
            _text_cell(plan_item_sheet, row, 10, json.dumps(goal_ids))
            if item.limit_minor is not None:
                plan_item_sheet.cell(row, 11, from_minor_units(item.limit_minor))

    note_sheet = workbook.create_sheet("Finance Notes")
    note_sheet.append(NOTE_HEADERS)
    note_sheet.freeze_panes = "A2"
    for note in notes:
        row = note_sheet.max_row + 1
        note_sheet.cell(row, 1, note.id)
        _text_cell(note_sheet, row, 2, note.title)
        _text_cell(note_sheet, row, 3, note.content or "")
        note_sheet.cell(row, 4, bool(note.is_pinned))

    output = BytesIO()
    workbook.save(output)
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="piggynest-backup.xlsx"'},
    )


def _fail(message):
    raise HTTPException(status_code=400, detail=message)


def _id(value, label):
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        _fail(f"{label} must be a positive integer")
    return value


def _non_negative_int(value, label):
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        _fail(f"{label} must be a non-negative integer")
    return value


def _bool(value, label):
    if isinstance(value, bool):
        return value
    if isinstance(value, int) and value in (0, 1):
        return bool(value)
    _fail(f"{label} must be a boolean")


def _string(value, label, maximum, required=False):
    if value is None and not required:
        return None
    if not isinstance(value, str) or (required and not value) or (maximum is not None and len(value) > maximum):
        _fail(f"{label} is invalid")
    return value


def _trimmed_name(value, label, maximum):
    raw = _string(value, label, maximum, required=True)
    trimmed = raw.strip()
    if not trimmed:
        _fail(f"{label} cannot be empty")
    return trimmed


def _parse_iso_date(value, label):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value.strip())
        except ValueError:
            pass
    _fail(f"{label} must be an ISO date")


def _decimal_number(value, label):
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not isfinite(value):
        _fail(f"{label} must be a finite number")
    return Decimal(str(value))


def _json_list(value, label):
    if value is None:
        return []
    if not isinstance(value, str):
        _fail(f"{label} must be a JSON array")
    try:
        parsed = json.loads(value or "[]")
    except ValueError:
        _fail(f"{label} is invalid JSON")
    if not isinstance(parsed, list):
        _fail(f"{label} must be a JSON array")
    return parsed


def _rows(workbook, name, headers):
    if name not in workbook:
        _fail(f"Missing sheet: {name}")
    sheet = workbook[name]
    if sheet.max_column != len(headers) or tuple(cell.value for cell in sheet[1]) != headers:
        _fail(f"Invalid columns in {name}")
    if sheet.max_row - 1 > MAX_ROWS:
        _fail(f"Too many rows in {name}")
    for cells in sheet.iter_rows(min_row=2):
        if any(cell.data_type == "f" for cell in cells):
            _fail(f"Formulas are not allowed in {name}")
        values = tuple(cell.value for cell in cells)
        if any(value is not None for value in values):
            yield cells[0].row, values


def _amount_minor(value, label, *, minimum=None):
    amount = _decimal_number(value, label)
    if amount is None or (minimum is not None and amount < minimum):
        _fail(f"{label} is invalid")
    try:
        return to_minor_units(amount)
    except ValueError:
        _fail(f"{label} must have at most two decimal places")


def _known_headers(workbook, sheet, current, *older):
    """Pick the older header row when a backup uses it; ``_rows`` rejects anything else."""
    found = tuple(cell.value for cell in next(workbook[sheet].iter_rows(max_row=1), ()))
    return found if found in older else current


def _parse_goals(workbook, banks):
    legacy = "Goals" not in workbook
    sheet, change_sheet = ("Savings Pockets", "Pocket Changes") if legacy else ("Goals", "Goal Changes")
    if sheet not in workbook:
        for name in ("Goal Changes", "Pocket Changes"):
            if name in workbook:
                _fail(f"{name} sheet requires its goals sheet")
        return {}
    goals = {}
    seen_names = set()
    for row, values in _rows(workbook, sheet, POCKET_HEADERS if legacy else GOAL_HEADERS):
        label = f"{sheet} row {row}"
        goal_id = _id(values[0], f"{label} id")
        if legacy:
            bank_id = _id(values[1], f"{label} bank_id")
            if bank_id not in banks:
                _fail(f"Unknown piggy bank in {label}")
            name = _trimmed_name(values[2], f"{label} name", 100)
            bank_name, currency = banks[bank_id]
            if name.casefold() in seen_names:
                # Pocket names were unique only within one PiggyBank.
                name = _trimmed_name(f"{name} ({bank_name})", f"{label} name", 100)
        else:
            name = _trimmed_name(values[1], f"{label} name", 100)
            currency = _string(values[2], f"{label} currency", 10, True)
        if goal_id in goals or name.casefold() in seen_names:
            _fail(f"Duplicate goal in {label}")
        seen_names.add(name.casefold())
        goals[goal_id] = {
            "name": name,
            "currency": currency,
            "initial_minor": _amount_minor(values[3], f"{label} starting_amount", minimum=Decimal("0")),
            "target_minor": (
                None if values[4] is None else _amount_minor(values[4], f"{label} target", minimum=Decimal("0.01"))
            ),
            "changes": {},
        }
    if change_sheet in workbook:
        for row, values in _rows(workbook, change_sheet, POCKET_CHANGE_HEADERS if legacy else GOAL_CHANGE_HEADERS):
            label = f"{change_sheet} row {row}"
            goal_id = _id(values[0], f"{label} id")
            day = _parse_iso_date(values[1], f"{label} day")
            if goal_id not in goals or day in goals[goal_id]["changes"]:
                _fail(f"Duplicate day or unknown goal in {label}")
            goals[goal_id]["changes"][day] = _amount_minor(values[2], f"{label} amount")
    for goal in goals.values():
        if goal["initial_minor"] + sum(goal["changes"].values()) < 0:
            _fail(f"Goal '{goal['name']}' cannot hold a negative amount")
    return goals


def _parse_plans(workbook, banks, goals):
    if "Plan Items" in workbook and "Financial Plans" not in workbook:
        _fail("Plan Items sheet requires Financial Plans sheet")
    if "Financial Plans" not in workbook:
        return []

    plans = {}
    active_count = 0
    plan_headers = _known_headers(workbook, "Financial Plans", PLAN_HEADERS, ALL_INCOME_PLAN_HEADERS)
    for row, values in _rows(workbook, "Financial Plans", plan_headers):
        plan_id = _id(values[0], f"Financial Plans row {row} plan_id")
        if plan_id in plans:
            _fail(f"Duplicate plan_id in Financial Plans row {row}")
        name = _trimmed_name(values[1], f"Financial Plans row {row} name", 100)
        period = _string(values[2], f"Financial Plans row {row} period", 20, True)
        if period not in VALID_PERIODS:
            _fail(f"Invalid period in Financial Plans row {row}")
        start_date = _parse_iso_date(values[3], f"Financial Plans row {row} start_date")
        income_mode = _string(values[4], f"Financial Plans row {row} income_mode", 20, True)
        if income_mode not in VALID_INCOME_MODES:
            _fail(f"Invalid income_mode in Financial Plans row {row}")

        manual_income = _decimal_number(values[5], f"Financial Plans row {row} manual_income")
        manual_income_minor = None
        if income_mode == "manual":
            if manual_income is None or manual_income <= Decimal("0"):
                _fail(f"Financial Plans row {row} manual_income must be positive when income_mode is manual")
            try:
                manual_income_minor = to_minor_units(manual_income)
            except ValueError:
                _fail(f"Financial Plans row {row} manual_income must have at most two decimal places")
        elif manual_income is not None:
            if manual_income < Decimal("0"):
                _fail(f"Financial Plans row {row} manual_income cannot be negative")
            try:
                manual_income_minor = to_minor_units(manual_income)
            except ValueError:
                _fail(f"Financial Plans row {row} manual_income must have at most two decimal places")

        is_active = _bool(values[6], f"Financial Plans row {row} is_active")
        if is_active:
            active_count += 1
            if active_count > 1:
                _fail("At most one financial plan can be active in a backup")

        raw_income = _json_list(values[7], f"Financial Plans row {row} income_categories_json") if len(values) > 7 else []
        if any(not isinstance(name, str) or len(name.strip()) > 100 for name in raw_income):
            _fail(f"Invalid income category in Financial Plans row {row}")

        plans[plan_id] = {
            "income_categories": clean_categories([canonical_category(name.strip()) for name in raw_income if name.strip()]),
            "name": name,
            "period": period,
            "start_date": start_date,
            "income_mode": income_mode,
            "manual_income": manual_income,
            "manual_income_minor": manual_income_minor,
            "is_active": is_active,
            "items": [],
        }

    if "Plan Items" in workbook:
        item_headers = _known_headers(
            workbook, "Plan Items", PLAN_ITEM_HEADERS, PRE_LIMIT_PLAN_ITEM_HEADERS, PRE_GOAL_PLAN_ITEM_HEADERS
        )
        for row, values in _rows(workbook, "Plan Items", item_headers):
            plan_id = _id(values[0], f"Plan Items row {row} plan_id")
            if plan_id not in plans:
                _fail(f"Unknown plan_id in Plan Items row {row}")
            sort_order = _non_negative_int(values[1], f"Plan Items row {row} sort_order")
            item_name = _trimmed_name(values[2], f"Plan Items row {row} name", 100)
            kind = _string(values[3], f"Plan Items row {row} kind", 10, True)
            if kind not in VALID_ALLOCATION_KINDS:
                _fail(f"Invalid kind in Plan Items row {row}")
            item_period = _string(values[4], f"Plan Items row {row} period", 20, True)
            if item_period not in VALID_PERIODS:
                _fail(f"Invalid period in Plan Items row {row}")

            percentage = _decimal_number(values[5], f"Plan Items row {row} percentage")
            amount = _decimal_number(values[6], f"Plan Items row {row} amount")
            if (percentage is None) == (amount is None):
                _fail(f"Plan Items row {row} must set exactly one of percentage or amount")
            if percentage is not None:
                if percentage != percentage.quantize(Decimal("0.01")) or percentage <= Decimal("0") or percentage > HUNDRED:
                    _fail(f"Invalid percentage in Plan Items row {row}")
            amount_minor = None
            if amount is not None:
                if amount <= Decimal("0"):
                    _fail(f"Amount in Plan Items row {row} must be positive")
                try:
                    amount_minor = to_minor_units(amount)
                except ValueError:
                    _fail(f"Amount in Plan Items row {row} must have at most two decimal places")

            raw_categories = _json_list(values[7], f"Plan Items row {row} categories_json")
            categories = []
            seen_cat_keys = set()
            for raw_cat in raw_categories:
                if not isinstance(raw_cat, str):
                    _fail(f"Invalid category entry in Plan Items row {row}")
                trimmed_cat = raw_cat.strip()
                if not trimmed_cat:
                    continue
                canon_cat = canonical_category(trimmed_cat)
                key = canon_cat.casefold()
                if key not in seen_cat_keys:
                    seen_cat_keys.add(key)
                    categories.append(canon_cat)

            raw_bank_ids = _json_list(values[8], f"Plan Items row {row} piggy_bank_ids_json")
            piggy_bank_ids = []
            for raw_bid in raw_bank_ids:
                bid = _id(raw_bid, f"Plan Items row {row} piggy_bank_id")
                if bid not in banks:
                    _fail(f"Unknown PiggyBank in Plan Items row {row}")
                if bid not in piggy_bank_ids:
                    piggy_bank_ids.append(bid)

            goal_ids = []
            for raw_pid in _json_list(values[9], f"Plan Items row {row} goal_ids_json"):
                pid = _id(raw_pid, f"Plan Items row {row} goal_id")
                if pid not in goals:
                    _fail(f"Unknown goal in Plan Items row {row}")
                if pid not in goal_ids:
                    goal_ids.append(pid)

            if item_headers == PRE_GOAL_PLAN_ITEM_HEADERS and kind == "target" and goal_ids and not piggy_bank_ids:
                kind = "goal"  # A target that followed pockets.
            links = {"cap": categories, "target": piggy_bank_ids, "goal": goal_ids}
            limit = _decimal_number(values[10], f"Plan Items row {row} limit") if len(values) > 10 else None
            limit_minor = None
            if limit is not None:
                if limit <= Decimal("0") or kind == "target" or goal_ids:
                    _fail(f"Invalid limit in Plan Items row {row}")
                try:
                    limit_minor = to_minor_units(limit)
                except ValueError:
                    _fail(f"Limit in Plan Items row {row} must have at most two decimal places")
            if kind != "cap" and not links[kind] and limit_minor is None:
                _fail(f"Item in Plan Items row {row} needs at least one {'goal' if kind == 'goal' else 'PiggyBank'}")
            if any(values for other, values in links.items() if other != kind):
                _fail(f"Item in Plan Items row {row} links something its kind does not use")

            plans[plan_id]["items"].append({
                "sort_order": sort_order,
                "row": row,
                "name": item_name,
                "kind": kind,
                "period": item_period,
                "percentage": percentage,
                "amount": amount,
                "amount_minor": amount_minor,
                "categories": categories,
                "piggy_bank_ids": piggy_bank_ids,
                "goal_ids": goal_ids,
                "limit_minor": limit_minor,
            })

    for plan in plans.values():
        items = sorted(plan["items"], key=lambda item: (item["sort_order"], item["row"]))
        plan["items"] = items
        # Goals had a total of their own before revision 0017; such plans must still import.
        totals = {"goal": Decimal("0"), "income": Decimal("0")}
        seen_names = set()
        seen_categories = set()
        seen_banks = set()
        seen_goals = set()
        for item in items:
            name_key = item["name"].casefold()
            if name_key in seen_names:
                _fail(f"Duplicate allocation name '{item['name']}' in plan '{plan['name']}'")
            seen_names.add(name_key)

            for cat in item["categories"]:
                cat_key = cat.casefold()
                if cat_key in seen_categories:
                    _fail(f"Duplicate category '{cat}' across caps in plan '{plan['name']}'")
                seen_categories.add(cat_key)

            for bid in item["piggy_bank_ids"]:
                if bid in seen_banks:
                    _fail(f"PiggyBank {bid} is linked to multiple targets in plan '{plan['name']}'")
                seen_banks.add(bid)

            for pid in item["goal_ids"]:
                if pid in seen_goals:
                    _fail(f"Goal {pid} is linked to multiple targets in plan '{plan['name']}'")
                seen_goals.add(pid)

            total = "goal" if item["kind"] == "goal" else "income"
            if item["percentage"] is not None:
                totals[total] += item["percentage"]
            elif item["amount"] is not None:
                if plan["income_mode"] != "manual" or not plan["manual_income"]:
                    _fail(f"Fixed-amount item '{item['name']}' in plan '{plan['name']}' requires manual income")
                per_plan_period = convert_period_amount(item["amount"], item["period"], plan["period"])
                totals[total] += per_plan_period * HUNDRED / plan["manual_income"]

        if max(totals.values()) > HUNDRED + SHARE_TOLERANCE:
            _fail(f"Allocations in plan '{plan['name']}' exceed 100% of income")

    return list(plans.values())


def _parse_notes(workbook):
    if "Finance Notes" not in workbook:
        return []
    notes = []
    seen_ids = set()
    for row, values in _rows(workbook, "Finance Notes", NOTE_HEADERS):
        note_id = _id(values[0], f"Finance Notes row {row} note_id")
        if note_id in seen_ids:
            _fail(f"Duplicate note_id in Finance Notes row {row}")
        seen_ids.add(note_id)
        title = _trimmed_name(values[1], f"Finance Notes row {row} title", 200)
        content = "" if values[2] is None else _string(values[2], f"Finance Notes row {row} content", None)
        is_pinned = _bool(values[3], f"Finance Notes row {row} is_pinned")
        notes.append({"title": title, "content": content, "is_pinned": is_pinned})
    return notes


def _parse(workbook):
    banks = {}
    names = set()
    for row, values in _rows(workbook, "Piggy Banks", BANK_HEADERS):
        bank_id = _id(values[0], f"Piggy Banks row {row} bank_id")
        name = _string(values[1], f"Piggy Banks row {row} name", 50, True)
        currency = _string(values[2], f"Piggy Banks row {row} currency", 10, True)
        if not NAME_PATTERN.fullmatch(name) or bank_id in banks or name in names:
            _fail(f"Duplicate or invalid piggy bank in row {row}")
        banks[bank_id] = (name, currency)
        names.add(name)

    transactions = []
    ids = set()
    groups = defaultdict(list)
    transaction_headers = tuple(cell.value for cell in workbook["Transactions"][1]) if "Transactions" in workbook else ()
    old_format = transaction_headers == OLD_TX_HEADERS
    tx_headers = (OLD_TX_HEADERS if old_format
                  else PRE_FX_TX_HEADERS if transaction_headers == PRE_FX_TX_HEADERS else TX_HEADERS)
    for row, values in _rows(workbook, "Transactions", tx_headers):
        tx_id = _id(values[0], f"Transactions row {row} entry_id")
        bank_id = _id(values[1], f"Transactions row {row} bank_id")
        if tx_id in ids or bank_id not in banks:
            _fail(f"Duplicate transaction or unknown piggy bank in row {row}")
        ids.add(tx_id)
        amount = values[2]
        if isinstance(amount, bool) or not isinstance(amount, (float, int)) or not isfinite(amount):
            _fail(f"Invalid amount in row {row}")
        try:
            to_minor_units(amount)
        except ValueError:
            _fail(f"Amount in row {row} must have at most two decimal places")
        tx_type = _string(values[3], f"Transactions row {row} type", 50, True)
        if tx_type not in {"expense", "income", "withdrawal", "deposit", "transfer", "transfer_out", "transfer_in"}:
            _fail(f"Invalid transaction type in row {row}")
        if ((tx_type == "transfer_out" and amount >= 0)
                or (tx_type == "transfer_in" and amount <= 0)):
            _fail(f"External transfer direction does not match amount in row {row}")
        category = canonical_category(_string(values[4], f"Transactions row {row} category", 100))
        description = _string(values[5], f"Transactions row {row} description", 255)
        date_value = values[6]
        try:
            tx_date = date_value if isinstance(date_value, datetime) else datetime.fromisoformat(date_value)
        except (TypeError, ValueError):
            _fail(f"Invalid date in row {row}")
        logical_id = values[7] if not old_format else values[7] or f"entry:{tx_id}"
        logical_id = _string(logical_id, f"Transactions row {row} transaction_id", 64, True)
        if logical_id.startswith("entry:"):
            if logical_id != f"entry:{tx_id}":
                _fail(f"Invalid individual transaction ID in row {row}")
            if tx_type == "transfer":
                _fail(f"Transfer in row {row} needs a shared transaction ID")
            group = None
        else:
            if tx_type != "transfer":
                _fail(f"Non-transfer transaction has shared transaction ID in row {row}")
            group = logical_id
        original_amount = values[8] if len(values) > 8 else None
        original_currency = values[9] if len(values) > 9 else None
        if (original_amount is None) != (original_currency is None):
            _fail(f"Transactions row {row} needs both original_amount and original_currency or neither")
        if original_amount is not None:
            if (isinstance(original_amount, bool) or not isinstance(original_amount, (float, int))
                    or not isfinite(original_amount) or original_amount == 0
                    or (original_amount > 0) != (amount > 0)):
                _fail(f"Invalid original_amount in row {row}")
            try:
                to_minor_units(original_amount)
            except ValueError:
                _fail(f"Original amount in row {row} must have at most two decimal places")
            original_currency = _string(original_currency, f"Transactions row {row} original_currency", 10, True)
            if group or original_currency == banks[bank_id][1]:
                _fail(f"Original currency in row {row} must differ from its piggy bank and not be a transfer")
            original_amount = float(original_amount)
        record = (bank_id, float(amount), tx_type, category, description, tx_date, group,
                  original_amount, original_currency)
        transactions.append(record)
        if group:
            groups[group].append(record)
    for group, pair in groups.items():
        if (len(pair) != 2 or pair[0][0] == pair[1][0]
                or not any(item[1] < 0 for item in pair)
                or not any(item[1] > 0 for item in pair)):
            _fail(f"Transfer group {group} must have debit and credit rows in different banks")
        same_currency = banks[pair[0][0]][1] == banks[pair[1][0]][1]
        if same_currency and sum(to_minor_units(item[1]) for item in pair) != 0:
            _fail(f"Transfer group {group} must have equal amounts in the same currency")
    categories = {}
    seen_names = set()
    if "Categories" in workbook:
        category_headers = _known_headers(workbook, "Categories", CATEGORY_HEADERS, ALL_COUNTED_CATEGORY_HEADERS)
        for row, values in _rows(workbook, "Categories", category_headers):
            name = _string(values[0], f"Categories row {row} name", 100, True)
            if name in seen_names:
                _fail(f"Duplicate category in row {row}")
            seen_names.add(name)
            counts = True if len(values) < 2 or values[1] is None else values[1]
            if not isinstance(counts, bool):
                _fail(f"Invalid counts_in_totals in Categories row {row}")
            # Old spellings such as Other/Others collapse into one category.
            canonical = canonical_category(name)
            categories[canonical] = categories.get(canonical, True) and counts

    goals = _parse_goals(workbook, banks)
    plans = _parse_plans(workbook, banks, goals)
    notes = _parse_notes(workbook)
    return banks, transactions, categories, goals, plans, notes


@router.post("/import")
async def import_account(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not file.filename or not file.filename.lower().endswith(".xlsx"):
        _fail("Choose a .xlsx backup file")
    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        _fail("File exceeds 10 MB limit")
    try:
        workbook = load_workbook(BytesIO(data), read_only=True, data_only=False)
        banks, transactions, categories, goals, plans, notes = _parse(workbook)
        workbook.close()
    except (InvalidFileException, BadZipFile, OSError, ValueError, KeyError, IndexError) as exc:
        _fail(f"Invalid Excel file: {exc}")

    existing = {bank.name for bank in db.query(PiggyBank).filter(PiggyBank.user_id == current_user.id)}
    conflicts = existing.intersection(name for name, _ in banks.values())
    if conflicts:
        _fail("Piggy bank already exists: " + ", ".join(sorted(conflicts)))
    existing_goals = {
        name.casefold() for (name,) in db.query(SavingsGoal.name).filter(SavingsGoal.user_id == current_user.id)
    }
    goal_conflicts = sorted(goal["name"] for goal in goals.values() if goal["name"].casefold() in existing_goals)
    if goal_conflicts:
        _fail("Goal already exists: " + ", ".join(goal_conflicts))

    try:
        bank_ids = {}
        for old_id, (name, currency) in banks.items():
            bank = PiggyBank(user_id=current_user.id, name=name, currency=currency)
            db.add(bank)
            db.flush()
            bank_ids[old_id] = bank.id
        group_ids = {}
        for (old_bank_id, amount, tx_type, category, description, tx_date, group,
             original_amount, original_currency) in transactions:
            if group and group not in group_ids:
                group_ids[group] = str(uuid4())
            db.add(Transaction(
                piggy_bank_id=bank_ids[old_bank_id], amount=amount, type=tx_type,
                category=category, description=description, date=tx_date,
                transfer_group_id=group_ids.get(group),
                original_amount_minor=None if original_amount is None else to_minor_units(original_amount),
                original_currency=original_currency,
            ))
        existing_categories = {category.name for category in db.query(Category).filter(Category.user_id == current_user.id)}
        new_categories = categories.keys() - existing_categories
        for name in new_categories:
            db.add(Category(user_id=current_user.id, name=name, counts_in_totals=categories[name]))

        goal_ids = {}
        for old_id, data in goals.items():
            goal = SavingsGoal(
                user_id=current_user.id,
                name=data["name"],
                currency=data["currency"],
                initial_minor=data["initial_minor"],
                target_minor=data["target_minor"],
                changes=[GoalChange(day=day, amount_minor=amount) for day, amount in data["changes"].items()],
            )
            db.add(goal)
            db.flush()
            goal_ids[old_id] = goal.id

        has_active_plan = (
            db.query(MonthlyPlan.id)
            .filter(MonthlyPlan.user_id == current_user.id, MonthlyPlan.is_active.is_(True))
            .first()
            is not None
        )
        for plan_data in plans:
            plan_active = False if has_active_plan else plan_data["is_active"]
            if plan_active:
                has_active_plan = True
            plan = MonthlyPlan(
                user_id=current_user.id,
                name=plan_data["name"],
                period=plan_data["period"],
                start_date=plan_data["start_date"],
                income_mode=plan_data["income_mode"],
                manual_income_minor=plan_data["manual_income_minor"],
                income_categories_json=json.dumps(plan_data["income_categories"]),
                is_active=plan_active,
            )
            db.add(plan)
            db.flush()
            for idx, item in enumerate(plan_data["items"]):
                db.add(PlanAllocation(
                    plan_id=plan.id,
                    name=item["name"],
                    kind=item["kind"],
                    period=item["period"],
                    percentage=item["percentage"],
                    amount_minor=item["amount_minor"],
                    categories_json=json.dumps(item["categories"]),
                    piggy_bank_ids_json=json.dumps([bank_ids[bid] for bid in item["piggy_bank_ids"]]),
                    goal_ids_json=json.dumps([goal_ids[pid] for pid in item["goal_ids"]]),
                    limit_minor=item["limit_minor"],
                    sort_order=idx,
                ))

        for note_data in notes:
            db.add(FinanceNote(
                user_id=current_user.id,
                title=note_data["title"],
                content=note_data["content"],
                is_pinned=note_data["is_pinned"],
            ))

        db.commit()
    except Exception:
        db.rollback()
        raise
    return {
        "piggy_banks_imported": len(banks),
        "transactions_imported": len(transactions),
        "categories_imported": len(new_categories),
        "goals_imported": len(goals),
        "plans_imported": len(plans),
        "notes_imported": len(notes),
    }
