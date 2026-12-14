# Pay-period activity

This slice connects saved paycheck allocations to recorded purchases and refunds.
It does not infer merchant categories or commitment matches. A household member
can assign all or part of a posted purchase/refund to one or more reserved
commitment occurrences. Source records stay immutable; assignments are revisioned
and audited, with permanent retry receipts.

For each reserved occurrence, coverage is its net assigned spending clamped
between zero and the original reserve. Available spending equals the saved
flexible amount minus net posted spending plus covered reserves. Remaining
reserves equal original reserves minus coverage. Savings remains the saved
allocation. These buckets conserve the paycheck less net posted spending.

Membership uses transaction dates in the household timezone. Late imports are
included when their posted date belongs to the period. Pending, superseded,
transfer, repayment, opening and income records do not count as spending.
Foreign-currency activity cannot be silently converted. Overlapping paycheck
periods must not imply a household-wide available amount by subtracting the same
activity from multiple income allocations; household aggregation remains an
explicit integration gate.

UI composition: existing review rows -> Assign payment -> reusable SelectField,
MoneyField, Stack and Cluster -> Save assignments. Split amounts use positive
entry magnitudes; source direction determines signed persistence. Keep the
original saved allocation distinct from current spending without repeated
transfer disclaimers. Real browser acceptance must prove assignment, reload,
clearing, read-only denial, and exact reserve/flexible changes.
