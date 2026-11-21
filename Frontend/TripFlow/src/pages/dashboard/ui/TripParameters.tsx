import type { Destination, TripInput } from '../model/types'

export function tripFields(trip?: TripInput) {
  return {
    destinationId: trip?.destinationId ?? '',
    startDate: trip?.startDate ?? '',
    endDate: trip?.endDate ?? '',
    travelers: String(trip?.travelers ?? 1),
    budgetRub: String(trip?.budgetRub ?? ''),
    hotelBudgetLimitRub: String(trip?.hotelBudgetLimitRub ?? ''),
    preferences: trip?.preferences ?? '',
  }
}

export type TripFields = ReturnType<typeof tripFields>

export function tripInput(fields: TripFields, allowHotelLimit: boolean): TripInput {
  const { destinationId, startDate, endDate, travelers, budgetRub, hotelBudgetLimitRub, preferences } = fields
  return {
    destinationId, startDate, endDate,
    travelers: Number(travelers), budgetRub: Number(budgetRub), preferences: preferences.trim() || null,
    ...(allowHotelLimit && { hotelBudgetLimitRub: startDate !== endDate && hotelBudgetLimitRub
      ? Number(hotelBudgetLimitRub) : null }),
  }
}

export function TripParameters({ fields, destinations, onChange, allowHotelLimit = false }: {
  fields: TripFields
  destinations: Destination[]
  onChange: (fields: TripFields) => void
  allowHotelLimit?: boolean
}) {
  function bind(name: keyof TripFields) {
    return {
      name, value: fields[name],
      onChange: (event: { currentTarget: { value: string } }) => onChange({ ...fields, [name]: event.currentTarget.value }),
    }
  }

  return <div className="trip-editor-fields">
    <label className="trip-editor-wide">Направление
      <select {...bind('destinationId')} required>
        <option value="" disabled>Выберите город</option>
        {destinations.map(({ id, city, countryName }) => <option key={id} value={id}>{city}, {countryName}</option>)}
      </select>
    </label>
    {destinations.length === 0 && <p className="trip-editor-wide" role="status">Справочник направлений пока недоступен.</p>}
    <label>Начало поездки
      <input type="date" {...bind('startDate')} min="0001-01-01" max="9999-12-31" required />
    </label>
    <label>Окончание поездки
      <input type="date" {...bind('endDate')} min={fields.startDate || '0001-01-01'} max="9999-12-31" required />
    </label>
    <label>Путешественники
      <input type="number" {...bind('travelers')} min={1} max={2147483647} required />
    </label>
    <label>Бюджет группы, ₽
      <input type="number" {...bind('budgetRub')} min={1} max={Number.MAX_SAFE_INTEGER} required
        aria-describedby="trip-budget-hint" />
      <small id="trip-budget-hint">На всю поездку, без дороги до города.</small>
    </label>
    {allowHotelLimit && (!fields.startDate || fields.startDate !== fields.endDate) &&
      <details className="trip-editor-wide planner-hotel-limit" open={fields.hotelBudgetLimitRub ? true : undefined}>
        <summary>Задать лимит на отель</summary>
        <label>Максимум на всю группу за все ночи, ₽
          <input type="number" {...bind('hotelBudgetLimitRub')} min={1} max={Number.MAX_SAFE_INTEGER} placeholder="Например, 30 000" />
        </label>
      </details>}
    <label className="trip-editor-wide"><span>Пожелания <small>(необязательно)</small></span>
      <textarea {...bind('preferences')} rows={3} maxLength={2000}
        placeholder="Например, отдельные номера и прогулки по городу" />
    </label>
  </div>
}
