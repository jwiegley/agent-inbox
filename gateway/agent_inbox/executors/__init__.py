"""The executors (design §12.2 item 5): what carries John's writes to their owners once their holds fall due, one at a
time for each session, under the session's lock that every executor shares."""
