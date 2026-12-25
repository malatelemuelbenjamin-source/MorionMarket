# PHASE 11 — BASE TABLE SECURITY TESTS

## Test Environment

- Project ref: `frogjclbysokffmlulur`
- Accounts used: `TEST_ADMIN_EMAIL`, `TEST_USER_EMAIL`
- Result: 32/32 PASS

## Matrix

| # | Scenario | Result |
|---|---|---|
| 1 | Anonymous delivery insertion denied | PASS |
| 2 | Anonymous ride insertion denied | PASS |
| 3 | Authenticated buyer can create authorized delivery | PASS |
| 4 | Authenticated buyer can create authorized ride | PASS |
| 5 | Buyer cannot impersonate another buyer | PASS (neutralized to signed-in buyer) |
| 6 | Requested status cannot be manipulated on insert | PASS (neutralized to `requested`) |
| 7 | Rider/driver identity cannot be assigned by buyer | PASS (neutralized to empty) |
| 8 | Anonymous users cannot read requested deliveries/rides | PASS |
| 9 | Anonymous users cannot update requested rows | PASS |
| 10 | Review author cannot be spoofed | PASS (neutralized to signed-in user) |
| 11 | Store question asker cannot be spoofed | PASS (neutralized to signed-in user) |
| 12 | Store question reply fields cannot be prepopulated | PASS |
| 13 | Guest store request submission works | PASS |
| 14 | Anonymous QR scan submission works | PASS |
| 15 | Invalid and oversized inputs rejected | PASS |
| 16 | Admin delivery insert works | PASS |
| 17 | Rider can accept a delivery | PASS |
| 18 | Buyer cannot assign rider identity on update | PASS |
| 19 | Store owner can reply to a question | PASS |

## Neutralization Note

The guard triggers neutralize spoofed insert values instead of rejecting every row. For example, an insert with another buyer email is stored with the signed-in buyer email. This prevents spoofed ownership while preserving legitimate workflows.

## Invalid Input Tests

- Oversized delivery buyer name and negative amounts were rejected.
- Invalid store request fields were rejected.
- Oversized QR scan fields were rejected.

## Conclusion

All tested base-table security scenarios passed on the isolated test project.
