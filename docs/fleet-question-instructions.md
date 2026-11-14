# The fleet's question instructions (F1a, F1b)

The two paragraphs below are the text for the fleet's instructions, word for word (contracts C8.12; design section 4.4): F1a, the shape of a question, and F1b, the sentence that names `inbox-declare`. John hands them to nix-config. Nothing else in this file binds, and nothing in this repository places them.

**The shape of a question.** Use your harness's question tool whenever the question has options. Keep the ask to 25 words or fewer, give at most four options of six words or fewer with the recommended one marked, and put the background above the question. Keep that background to a short paragraph of about 60 words; put anything longer in a file you name.

**Declaring a question.** When you ask John in prose, or your question blocks other work, is time-sensitive, has a deadline after which you will act alone, or authorizes a protected action, run `inbox-declare` just before you ask: give it the ask word for word as you are about to write it, then end your reply with that question. `inbox-declare --help` lists its flags. If the command is missing or fails, ask all the same.
