// "Try it": say a meal, see it worked out, hear the coach. Nothing is saved.
(() => {
  const MAX_SECONDS = 28; // Saaras takes up to 30 seconds at a time.
  const $ = (id) => document.getElementById(id);
  const mic = $("mic"), hint = $("hint"), error = $("error"), result = $("result"), replay = $("replay"), go = document.querySelector("#form button");
  // One player, unlocked by the first tap, so that phones let the coach speak by itself.
  const player = new Audio();
  const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  let recorder = null, clock = null, turn = 0;

  const say = (text) => (hint.textContent = text);
  const kcal = (n) => `${Math.round(n).toLocaleString("en-IN")} kcal`;
  function fail(message) {
    error.textContent = message;
    error.hidden = !message;
    say("Tap and speak");
  }
  function busy(on) {
    mic.disabled = go.disabled = on;
  }
  function unlock() {
    if (player.src) return player.pause();
    player.src = SILENCE;
    player.play().catch(() => {});
  }

  async function ask(path, body) {
    let res;
    try {
      res = await fetch(`/api/try/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(50000) });
    } catch {
      throw new Error("No connection. Please try again.");
    }
    const answer = await res.json().catch(() => ({}));
    if (res.ok) return answer.data;
    const heard = answer.error?.details?.heard;
    throw new Error((heard ? `We heard "${heard}". ` : "") + (answer.error?.message ?? "Something went wrong. Please try again."));
  }

  /** The language a typed meal is answered in, from its letters. */
  function languageOf(text) {
    const scripts = [[/[\u0980-\u09FF]/, "bn-IN"], [/[\u0A80-\u0AFF]/, "gu-IN"], [/[\u0C80-\u0CFF]/, "kn-IN"], [/[\u0D00-\u0D7F]/, "ml-IN"], [/[\u0B00-\u0B7F]/, "od-IN"], [/[\u0A00-\u0A7F]/, "pa-IN"], [/[\u0B80-\u0BFF]/, "ta-IN"], [/[\u0C00-\u0C7F]/, "te-IN"], [/[\u0900-\u097F]/, "hi-IN"]];
    return scripts.find(([letters]) => letters.test(text))?.[1] ?? "en-IN";
  }

  async function run(input) {
    const mine = ++turn;
    busy(true);
    fail("");
    result.hidden = true;
    say(input.text ? "Working out your meal…" : "Listening back…");
    try {
      const meal = await ask("meal", input);
      const total = (key) => meal.items.reduce((sum, item) => sum + item[key], 0);
      $("heard").textContent = `"${meal.text}"`;
      $("items").replaceChildren(...meal.items.map((item) => {
        const li = document.createElement("li"), name = document.createElement("span"), amount = document.createElement("small"), energy = document.createElement("b");
        amount.textContent = /^pieces?$/i.test(item.unit) ? `${item.quantity}` : `${item.quantity} ${item.unit}`;
        name.append(item.name, amount);
        energy.textContent = kcal(item.caloriesKcal);
        li.append(name, energy);
        return li;
      }));
      $("total").textContent = kcal(total("caloriesKcal"));
      $("reply").textContent = "Your coach is thinking…";
      $("coach").hidden = false;
      replay.disabled = true;
      result.hidden = false;
      result.scrollIntoView({ behavior: "smooth", block: "nearest" });
      say("Tap to say another meal");
      busy(false);
      try {
        const coach = await ask("coach", {
          language: meal.language ?? languageOf(meal.text),
          foods: meal.items.slice(0, 15).map((i) => `${i.quantity} ${/^pieces?$/i.test(i.unit) ? "" : `${i.unit} `}${i.name}`.slice(0, 120)),
          caloriesKcal: total("caloriesKcal"),
          proteinG: total("proteinG"),
        });
        if (mine !== turn) return;
        $("reply").textContent = coach.text;
        replay.disabled = false;
        player.src = `data:${coach.mediaType};base64,${coach.audioBase64}`;
        // Not over someone who has started to speak again.
        if (!recorder) player.play().catch(() => {});
      } catch {
        // The meal is there either way.
        if (mine === turn) $("coach").hidden = true;
      }
    } catch (err) {
      fail(err.message);
      busy(false);
    }
  }

  function stopped() {
    clearInterval(clock);
    recorder?.stream.getTracks().forEach((track) => track.stop());
    recorder = null;
    mic.classList.remove("on");
    $("mic-label").textContent = "Start speaking";
  }

  async function record() {
    fail("");
    unlock();
    busy(true);
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return fail("Allow the microphone in your browser to speak, or type your meal below.");
    } finally {
      busy(false);
    }
    const chunks = [], started = Date.now();
    recorder = new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => {
      const type = (recorder?.mimeType || "audio/webm").split(";")[0];
      stopped();
      if (Date.now() - started < 600) return fail("Tap once, say what you ate, then tap again.");
      const reader = new FileReader();
      reader.onload = () => run({ audioBase64: reader.result.slice(reader.result.indexOf(",") + 1), mediaType: type });
      reader.onerror = () => fail("That recording couldn't be read. Please try again.");
      reader.readAsDataURL(new Blob(chunks, { type }));
    };
    recorder.start();
    mic.classList.add("on");
    $("mic-label").textContent = "Stop speaking";
    const tick = () => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      say(`Listening… 0:${String(seconds).padStart(2, "0")}. Tap to finish`);
      if (seconds >= MAX_SECONDS && recorder?.state === "recording") recorder.stop();
    };
    tick();
    clock = setInterval(tick, 250);
  }

  mic.addEventListener("click", () => (recorder ? recorder.state === "recording" && recorder.stop() : record()));
  $("form").addEventListener("submit", (event) => {
    event.preventDefault();
    const text = $("text").value.trim();
    if (text.length < 2 || recorder) return;
    unlock();
    run({ text });
  });
  replay.addEventListener("click", () => {
    player.currentTime = 0;
    player.play().catch(() => {});
  });

  if (!navigator.mediaDevices || !window.MediaRecorder) {
    mic.disabled = true;
    say("This browser can't record. Type your meal below.");
  }
})();
