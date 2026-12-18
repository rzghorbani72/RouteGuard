import { messages } from "../messages";

const text = messages.en;

export function TripDetailsFields() {
  return (
    <>
      <div className="trip-details-heading">
        <p className="form-kicker panel-kicker">{text.detailsSection}</p>
      </div>
      <div className="fields">
        <label>
          {text.departure}
          <input name="departure" type="datetime-local" required />
          <small>
            {text.browserTimeZone}:{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone ||
              text.unknownTimeZone}
          </small>
        </label>
        <label>
          {text.weight}
          <input
            name="weight"
            type="number"
            min="0"
            defaultValue="1000"
            step="any"
            required
          />
        </label>
        <label>
          {text.interval}
          <select name="interval" defaultValue="25">
            <option value="10">10 {text.miles}</option>
            <option value="25">25 {text.miles}</option>
            <option value="50">50 {text.miles}</option>
          </select>
        </label>
      </div>
    </>
  );
}
