# Bad-value determination addendum

This file is the bad-value coverage text. It is not signed. `BAD_VALUE_ADDENDUM_SHA256` stays null until Mark's own commit replaces this text with his signed text and pins the hash of that signed file, together with a matching record in `expert-determination.yaml`. Until that pin, config preflight refuses `source = prod-clone`.

## What is quarantined

A bad stored value is quarantined. It does not stop the run.

- A date of birth that is not a calendar date, not `YYYY-MM-DD`, or that carries a time suffix is blanked to NULL. Reason: `dob_unreadable`.
- A date of birth whose year is 0001 through 0099 is blanked to NULL. Reason: `dob_year_out_of_range`.
- A DATETIME or TIMESTAMP value the map transforms that cannot be read is blanked to NULL. Reason: `datetime_unreadable`.
- A `scrub_fake` JSON leaf that is not text is set to NULL and the key is kept. Reason: `json_value_unreadable`.
- A non-numeric child of a numeric object is dropped. The drop is counted the same way. Reason: `json_value_unreadable`.

The description stored with a count is fixed text for the reason code. It is never built from the stored value.

## What still stops the run

Structure, an unmapped table or column, a map and determination mismatch, the watermark, the identity probe, provenance, a JSON id path, `host_type`, a non-positive id, and an orphan count over the ceiling still fail closed. There is no threshold that stops a run. A share above one percent of the preflight non-NULL rows is a notice only.
