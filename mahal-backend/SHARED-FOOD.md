# Shared food pilot

Migration `20270102001000_mahal_shared_food.sql` adds one row per household per Monday (ISO date), independent of the private finance backup. Authenticated owners/editors can save a plan or check individual needed groceries; viewers can only read. All operations use existing membership helpers. No direct table grants.

## JSON contract
All public RPCs return an object, not an array:
```json
{
  "ok": true,
  "week": "2027-01-04",
  "version": 1,
  "plan": {"slots": {}, "stock": []},
  "ingredients": [
    {"key":"[\"rice\",\"kg\"]","name":"Rice","unit":"kg","qty":700,"have":100,"need":600,"checked":false}
  ],
  "planner":{"user_id":"...","email":"verified@example.com","display_name":"Jayson","planned_at":"..."}
}
```

- `mahal_food_get(p_household_id,p_week)`: empty state version 0, no planner.
- `mahal_food_save_plan(p_household_id,p_week,p_expected_version,p_plan,p_display_name)`: replaces only the single week's food plan, stamps authenticated verified identity. `p_plan` must be exactly `{slots,stock}`: slots keys `0-0`.. `6-2` with values matching the Mahal core snapshot `{recipeId,name,baseServings,servings,ingredients:[{name,qty,unit}]}`. Stock is array of `{name,qty,unit}`. No money/transactions or extra keys allowed. All quantities expressed as thousandths of their units. Max 21 slots, 60 ingredients each, 500 pantry rows, 512 KiB serialized plan. Presentation name is optional and user-supplied, never authentication; show verified email alongside it. No-op save preserves original planner.
- `mahal_food_check(p_household_id,p_week,p_expected_version,p_key,p_checked)`: modifies a single grocery checkbox (need must exceed zero); retains plan attribution.
- A stale version returns `ok:false` and current snapshot. Keep local draft and show conflict; don't automatically overwrite.
- Ingredients are server-derived, normalized by trimmed/collapsed case-insensitive name and unit, g→kg and mL→L, scaled by servings/baseServings; sum first and ceil once. Pantry stock canonicalizes same names/units, decreases required purchase quantity. Already-checked rows remain checked only if their required quantity is unchanged. Changing a quantity resets that checkbox. Purchases and actual cost remain entirely offline and are never consulted by this food service.
- Grocery progress is checkmark only; no claims about actual purchases or expense tracking. Local financial records cannot be overwritten by this feature.

## Validation
Run the baseline accounts migration first, then shared-food migration. Use `tests/food-integration.sql` on a disposable/test project with admin SQL access. It creates four fictional accounts and two fictional households, exercises authenticated-role functions, and rolls back. Never use real household data as test fixture. Verify frontend with two independently authenticated accounts plus viewer and signed-out state; do not publish until isolation and save/check attribution are demonstrated.

No automatically transmitted offline records; user explicitly picks household, week and save. Read/share only food and planner identity to authorized members; sign-out clears private in-memory render. Any personal named fields in meal title or ingredients should not contain sensitive facts. No external AI or new paid service.
