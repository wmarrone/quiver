# SAMPLE TASK — format reference only

> **This is not a real task.** Copy this structure when authoring new files in [`tasks/`](./).

## Summary

Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris.

## Background

Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.

## Requirements

1. Add `exampleHelper(input: string): string` to a module of your choosing.
2. Return a non-empty string for non-empty input.
3. Throw if input is not a string.
4. Export the function from the package index.
5. Add unit tests alongside the implementation.

## Formula

Placeholder formula (replace with real math or logic when writing a real task):

$$
y = f(x) = x + 1
$$

**Example:** `exampleHelper("alpha")` → `"alpha-processed"`

## Flow

```mermaid
flowchart TD
    A["Input"] --> B{"Valid?"}
    B -->|no| C["Throw"]
    B -->|yes| D["Transform"]
    D --> E["Return result"]
```

## Acceptance criteria

- [ ] Happy path returns expected output for a representative input
- [ ] Empty or edge-case inputs behave as specified
- [ ] Invalid input throws the documented error type
- [ ] Unit tests cover the cases above

## Out of scope

- Performance optimization
- UI changes
- Integration with external services

## Notes

Curabitur pretium tincidunt lacus. Nulla gravida orci a odio. Nullam varius, turpis et commodo pharetra, est eros bibendum elit, nec lorem magna erat feugiat purus.
