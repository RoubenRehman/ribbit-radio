# Ribbit Radio

Voice chat for a D&D party, in the browser. Start a session, share its four words
(`grumpy-owlbear-hoards-turnips`), and talk: **[ribbit.frogpond.top](https://ribbit.frogpond.top)**

- Voice and optional video, with no accounts and nothing to install
- Whispering to one person
- Voice of God for the room master: loud, echoing, and everyone else goes quiet
- YouTube music that plays in step for everyone
- 3D dice from D4 to D100 that roll across everyone's screen, in ten skins

There is no backend. A web server only hands out static files, and public relays introduce the browsers to
each other. Voices, video and dice then travel directly between them, encrypted.

## How it works

- `src/main.ts` is the page and the state of the call. `src/pond.ts` shows the people, and
  `src/code-boxes.ts` is where a code is typed or pasted.
- `src/code.ts` makes and checks session codes, and stretches a code into a room ID and password.
- `src/session.ts` finds the other browsers through public Nostr relays, using
  [Trystero](https://github.com/dmotz/trystero), and sends voice and messages. Nothing else imports Trystero.
- `src/audio.ts` sends the raw mic and plays voices through plain audio elements, because Web Audio adds
  about 60 ms. Web Audio only handles the meters, Voice of God, dimming and whispers.
- `src/master.ts` decides who the room master is. Every browser works it out from what each person
  publishes, so nothing has to keep track centrally.
- `src/music.ts` keeps the shared YouTube list and everyone's players in step. The master's player sets
  the pace, and the others correct themselves when they drift. `src/youtube.ts` talks to YouTube.
- `src/dice.ts` is the dice bar. The roller's browser picks the number and sends it with a random seed.
  `src/dice-physics.ts` then works out the throw for each window, and puts the agreed number on the side
  that ends up on top. `src/dice-table.ts` draws it with three.js, `src/dice-skins.ts` has the skins, and
  `src/dice-effects.ts` adds confetti to a 20 and lightning to a 1 on the D20.

## Good to know

- Everyone connects to everyone, which suits groups of up to about 9.
- Some strict networks and VPNs block direct connections. There is no TURN relay to fall back on.
- People in a session can see each other's IP addresses. Anyone with the code can join.
- Headphones avoid echo.
- Once there is music, everyone's browser loads it from YouTube directly, ads included.
- Cameras send at most 600 kbps to each person and 2.4 Mbps in total.
- Whispers never reach anyone else's browser: the sound is cut before it leaves yours.

## Development

```sh
npm install
npm run dev     # local server
npm run lan     # HTTPS on port 4173 for other devices on your network
npm test        # unit tests
npm run build
npm run e2e     # a real call between Chromium and Firefox over the public relays
```

`npm run e2e` needs a build first, and both browsers on your `PATH` or in `CHROMIUM` and `FIREFOX`.
The tests never use your real sound devices. Firefox gets a dummy one, which needs `pulseaudio` on your
`PATH` or in `PULSEAUDIO`. On NixOS: `nix shell nixpkgs#chromium nixpkgs#pulseaudio -c npm run e2e`.

Pushing to `main` tests, builds and deploys the site.

## Self-hosting behind Traefik

`npm run build`, then `docker build -t ribbit-radio:0.5.1 .` on the host and `docker compose up -d`.
Put your own domain into `compose.yaml` first. It expects a Traefik network called `frontend` and a
certificate resolver called `cloudflare`.

## License

[MIT](LICENSE)
