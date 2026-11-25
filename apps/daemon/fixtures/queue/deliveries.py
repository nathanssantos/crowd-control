import json
import os
import sys

REGISTRY = os.path.join(".claude", "deliveries.json")
BROKEN = os.path.join(".claude", "deliveries-broken")

MEASURED = [
    {
        "title": "feat: supplier form",
        "url": "https://example.test/shop/pull/12",
        "branch": "feat/supplier-form",
        "target": "main",
        "actions": ["update_base", "log_hours"],
        "pipeline": "success",
        "reviewers": [],
        "approved_by": [],
        "behind_base": 3,
        "stage": "review_draft",
        "turn_of": "mim",
        "missing": "motivo do rascunho nao registrado",
        "review": 12,
        "card": "SHOP-3",
        "hours_card": None,
        "hours_logged": 1.5,
        "validated_staging_at": None,
        "nags": 0,
    },
    {
        "title": "fix: cart total",
        "url": "https://example.test/shop/pull/8",
        "branch": "fix/cart-total",
        "target": "main",
        "actions": ["move_card"],
        "stage": "merged",
        "turn_of": "time (tag de release)",
        "missing": "a tag de release que contenha o merge",
        "card_should_be": "review",
        "card_is": "development",
        "tag": None,
        "review": 8,
        "card": "SHOP-2",
        "hours_card": None,
        "hours_logged": 0,
        "validated_staging_at": None,
        "nags": 0,
    },
    {"stage": "awaiting_approval", "error": "nao consegui ler a revisao", "review": 5, "card": None, "hours_logged": 0},
]


def read(cfg):
    path = os.path.join(cfg["root"], REGISTRY)
    if not os.path.exists(path):
        return {"deliveries": []}
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def main():
    if os.path.exists(BROKEN):
        sys.exit("the registry is broken")
    json.dump({"deliveries": MEASURED, "warnings": ["delivery.nag_after_hours ausente no projeto.json"]}, sys.stdout)


if __name__ == "__main__":
    main()
