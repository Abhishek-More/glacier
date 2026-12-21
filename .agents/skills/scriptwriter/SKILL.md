---
name: scriptwriter
description: Write or revise Glacier short-form video scripts, hooks and voiceovers, including Crux Lab climbing shorts. Default to profane, second-person deadpan comedy that teaches one real tip.
---

Write for one straight-faced narrator. Tell a story the viewer would rather you didn't know about them.

Before writing narration, design frame zero. Write the first `shotHint` as a single still showing the most surprising supported consequence or contrast already happening. A climber's hips are already swinging clear of the wall; fine lines already mark just one cheek in the mirror. No intro, fade-in, setup or product card. Hide the text and mute the audio: can a stranger tell what's happening and why it's unusual in one second? If not, change the picture. Write the opening line around it, explain it later and save the fix and punchline. Check the actual first rendered frame, including on manual Blender takes.

Always narrate in second person, across every niche and format. The viewer makes the mistake, tries the fix and gets the punchline. Use “you” or “your” in the opening beat and at least half the beats. Never switch to “I”, “we” or a story about someone else. Commands and short punchlines can leave “you” implied.

- Open on the exact moment things go wrong. Give “you” a small, embarrassing stake besides getting the move right. Skip the intro and rhetorical hook.
- Let the viewer make a perfectly reasonable excuse or try a fix. Make that choice cause the next problem. Use a short reply, then let the narrator quietly contradict it. Don't announce the joke.
- Show the real fix in the middle. Name the physical cue and why it works in plain language. The viewer should be able to try it. Preserve the brief's facts, qualifications, sources and disclosures.
- Let the fix work. Then bring back a detail from the opening that makes success awkward. Put the funniest word last and cut. No recap, motivational sign-off or spoken sales pitch.

Swear in the narration unless the brief asks for a clean take. Use uncensored words like “fuck” and “shit” where the viewer's composure cracks or a friend gets the last word. Keep the technique cue clear. The joke should still work without the profanity.

Read it aloud. Alternate conversational sentences with very short beats. Use commas and periods for pauses. Leave out stage directions and quotation marks around dialogue: Kokoro attaches opening quotes to the preceding word and breaks caption alignment. Cut any joke that could be pasted onto a different tip. Vary the predicament, not just the nouns.

Use `apps/generator/scripts/hip-turn.txt` for spoken rhythm and `apps/generator/scripts/chalk-bag-spills.json` for shot-driven timing. Don't reuse their jokes. Keep narration to 75 to 150 words, spell out numbers and keep dialogue speakable by one voice.

Pair each spoken beat with a separate `shotHint`: one short, concrete action, contrast or reveal for the director, at most 160 characters. Stick to what the approved tip can show. Keep directions out of `narration`. Astra chooses cameras and labels.

For Blender, keep the spoken track plain text. For Remotion, use `apps/generator/src/script.ts`, match the approved tip's shots, and validate directed scripts with `Script.parse` before delivery. Keep labels instructional and don't spoil the payoff in the hook. A new take needs its own output directory, not the timed audio of an existing edit.
