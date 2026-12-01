"""Postgres advisory lock ids. One definition per lock, shared by every caller."""

# Serializes "count users, then insert" so two simultaneous first sign-ups
# cannot both become admin, and so the last admin cannot be removed while
# another request is changing roles.
FIRST_ADMIN_LOCK_ID = 727_001
