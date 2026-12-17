
const $ = id => document.getElementById(id);
const API_BASE = "https://jolt-ai-production.up.railway.app".replace(/\/$/, "");

// Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyAoREJUuKwW6AT2jD5YJfpArJixZTHK3Bo",
  authDomain: "jolt-ai-6767.firebaseapp.com",
  projectId: "jolt-ai-6767",
  storageBucket: "jolt-ai-6767.firebasestorage.app",
  messagingSenderId: "330821994905",
  appId: "1:330821994905:web:ee61e7b9215c5484a02b08",
  measurementId: "G-5B56XTXYRR"
};

const chapters = [
  [1,"Travel graphs",30,"Distance from graphs; drawing travel graphs; time taken; average speed; journeys with several parts; interpreting travel graphs."],
  [2,"Working with numbers",51,"Range of values for a corrected number; fractions and decimals; fraction operations; reciprocals; recurring decimals; standard form."],
  [3,"Probability",63,"Mutually exclusive and independent events; adding and multiplying probabilities; tree diagrams; Venn diagrams."],
  [4,"Percentages",82,"Percentage increase and decrease; income tax; sale reductions; original quantities; interest; compound percentages."],
  [5,"Ratio and proportion",102,"Direct and inverse proportion; ratios; division in a ratio."],
  [6,"Algebraic products",128,"Brackets; products of two brackets; patterns; important products; expansions; identities and equations."],
  [7,"Algebraic factors",141,"Factors; common factors; factorising quadratic expressions; difference of two squares."],
  [8,"Organising and summarising data",154,"Large data sets; stem-and-leaf diagrams; mean; median; cumulative frequency; interquartile range."],
  [9,"Formulas",180,"Constructing formulas; substitution; changing the subject; nth term; arithmetic and geometric progressions."],
  [10,"Simultaneous equations",197,"Solving simultaneous equations; special cases; word problems; graphical solutions."],
  [11,"Quadratic equations",219,"Solving quadratic equations; factorisation; forming equations; trial and improvement."],
  [12,"Graphs",235,"Straight lines; parabolas; quadratic, cubic and reciprocal graphs; inverse proportion; gradients."],
  [13,"Areas and volumes",264,"Trapezium area; units; arcs and sectors; prism volume; imperial units; dimensions of a formula."],
  [14,"Transformations",284,"Negative scale factors; invariant points; reflections; rotations; compound transformations; vectors; translations."],
  [15,"Similar figures",305,"Similar figures and triangles; corresponding vertices and sides; scale factors; missing lengths."],
  [16,"Trigonometry: tangent of an angle",340,"Tangent ratio; sides of a right-angled triangle; finding sides and angles using tangent."],
  [17,"Sine and cosine of an angle",361,"Sine and cosine ratios; all three trigonometric ratios; hypotenuse; applications."],
  [18,"Problems in three dimensions",379,"Solids; cubes; cuboids; prisms; pyramids; cones; spheres."],
  [19,"Geometry and proof",390,"Deductive proof; disproving a hypothesis; circle facts; tangents; tangent property."],
  [20,"Congruent triangles",402,"Congruence tests; parallelograms; quadrilaterals; constructions; angle bisectors; perpendicular bisectors."]
];

let selected = "";
let history = [];
let attached = null;
let currentUser = null;
let firebaseAuth = null;
let googleProvider = null;
let firebaseSignOut = null;

// FIX: Make the Firebase sign-in function available to the login button.
let firebaseSignInWithPopup = null;

function showLogin() {
  if ($("joltLogin")) return;

  const style = document.createElement("style");
  style.textContent = `
    #joltLogin {
      position:fixed; inset:0; z-index:99999;
      background:#0d1020; display:flex;
      align-items:center; justify-content:center;
      font-family:inherit; padding:20px;
    }
    #joltLogin .login-card {
      background:#171b30; color:white; padding:38px;
      border-radius:22px; width:100%; max-width:390px;
      text-align:center; border:1px solid #303754;
    }
    #joltLogin h1 {font-size:30px;margin:0 0 8px}
    #joltLogin p {color:#aeb6d0;line-height:1.6}
    #joltLogin button {
      width:100%;padding:14px;border-radius:12px;
      border:0;background:white;color:#202124;
      font-size:15px;font-weight:700;cursor:pointer;
      margin-top:20px;
    }
    #joltLogin button:disabled {opacity:.6;cursor:wait}
    #joltLogin .login-error {color:#ff9999;font-size:13px}
  `;
  document.head.appendChild(style);

  const overlay = document.createElement("div");
  overlay.id = "joltLogin";
  overlay.innerHTML = `
    <div class="login-card">
      <h1>Jolt</h1>
      <p>Your personal maths tutor.<br>Sign in to start learning.</p>
      <button id="googleLoginButton">Continue with Google</button>
      <p id="loginError" class="login-error"></p>
      <p style="font-size:12px">Your learning space, powered by Jolt.</p>
    </div>
  `;
  document.body.appendChild(overlay);

  $("googleLoginButton").onclick = async () => {
    const button = $("googleLoginButton");
    button.disabled = true;
    button.textContent = "Signing you in…";
    $("loginError").textContent = "";

    try {
      if (!firebaseSignInWithPopup) {
        throw new Error("Google sign-in is still loading. Please refresh.");
      }

      await firebaseSignInWithPopup(firebaseAuth, googleProvider);
    } catch (error) {
      $("loginError").textContent =
        error.message || "Sign-in failed. Please try again.";
      button.disabled = false;
      button.textContent = "Continue with Google";
    }
  };
}

function hideLogin() {
  $("joltLogin")?.remove();
}

function addAccountButton() {
  if ($("joltAccount")) return;

  const button = document.createElement("button");
  button.id = "joltAccount";
  button.style.cssText =
    "position:fixed;top:12px;right:14px;z-index:1000;padding:9px 13px;border-radius:20px;border:1px solid #555;background:#171b30;color:white;cursor:pointer;font-size:12px;";
  button.textContent = currentUser?.displayName || "My account";

  button.onclick = async () => {
    if (confirm("Sign out of Jolt?")) {
      await firebaseSignOut(firebaseAuth);
    }
  };

  document.body.appendChild(button);
}

function removeAccountButton() {
  $("joltAccount")?.remove();
}

function requireLogin() {
  if (!currentUser) {
    showLogin();
    throw new Error("Please sign in with Google first.");
  }
}

async function authHeaders() {
  requireLogin();
  const token = await currentUser.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

function initChapters() {
  const list = $("chapterList");
  const select = $("chapterSelect");

  if (!list || !select) return;

  list.innerHTML = "";
  select.innerHTML = '<option value="">Choose a chapter</option>';

  chapters.forEach(c => {
    const label = `${c[0]}. ${c[1]}`;

    const b = document.createElement("button");
    b.className = "chapter";
    b.textContent = label;
    b.onclick = () => choose(c[0]);
    list.appendChild(b);

    const o = document.createElement("option");
    o.value = c[0];
    o.textContent = label;
    select.appendChild(o);
  });

  select.onchange = () => choose(select.value);
}

function choose(n) {
  selected = String(n);
  const c = chapters.find(x => x[0] === Number(n));
  if (!c) return;

  $("chapterSelect").value = selected;
  $("topTitle").textContent = `Chapter ${c[0]} · ${c[1]}`;

  document.querySelectorAll(".chapter").forEach((b, i) => {
    b.classList.toggle("active", i === c[0] - 1);
  });

  if (!$("chat").children.length) {
    $("welcome").classList.add("hidden");
    add("assistant",
      `Let's get into **${c[1]}**!\n\n` +
      `This chapter starts around page ${c[2]}.\n\n` +
      `Topics: ${c[3]}\n\n` +
      `What are we tackling today?`
    );
  }
}

function cleanAnswer(answer) {
  return String(answer || "")
    .replace(/\$\$([\s\S]*?)\$\$/g, "$1")
    .replace(/\\\[([\s\S]*?)\\\]/g, "$1")
    .replace(/\\\(([\s\S]*?)\\\)/g, "$1")
    .replace(/\$([^$\n]+)\$/g, "$1")
    .replace(/\\text\{([^}]*)\}/g, "$1")
    .replace(/\\times/g, "×")
    .replace(/\\div/g, "÷")
    .replace(/\\cdot/g, "·")
    .trim();
}

function add(role, text) {
  $("welcome")?.classList.add("hidden");

  const row = document.createElement("div");
  row.className = `message ${role}`;

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = role === "user" ? "Y" : "J";

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = role === "assistant" ? cleanAnswer(text) : text;

  row.append(avatar, bubble);
  $("chat").appendChild(row);
  row.scrollIntoView({ behavior: "smooth", block: "end" });
}

async function send(prompt) {
  requireLogin();

  const text = (prompt ?? $("message").value).trim();
  if (!text && !attached) return;

  const chapterData = selected
    ? chapters.find(x => x[0] === Number(selected))
    : null;

  const chapterContext = chapterData
    ? `Chapter ${chapterData[0]}: ${chapterData[1]}. Topics: ${chapterData[3]}`
    : "No chapter selected. Answer as a general Class 9 mathematics question.";

  $("message").value = "";
  add("user", text + (attached ? `\n[Image attached: ${attached.name}]` : ""));

  const btn = $("sendBtn");
  btn.disabled = true;
  btn.textContent = "Thinking…";

  try {
    const form = new FormData();
    form.append("message", text);
    form.append("chapter", chapterContext);
    form.append("history", JSON.stringify(history.slice(-8)));

    if (attached) form.append("file", attached);

    const headers = await authHeaders();

    const r = await fetch(`${API_BASE}/api/chat`, {
      method: "POST",
      headers,
      body: form
    });

    const responseText = await r.text();
    let data = {};

    try {
      data = responseText ? JSON.parse(responseText) : {};
    } catch {
      throw new Error(`The Jolt server returned an unexpected response (${r.status}).`);
    }

    if (!r.ok) throw new Error(data.error || `Server error ${r.status}`);

    const answer = cleanAnswer(data.reply || "Hmm, let's try that again!");
    add("assistant", answer);

    history.push(
      { role: "user", content: text },
      { role: "assistant", content: answer }
    );
  } catch (e) {
    add("assistant", `Oops! ${e.message}`);
  } finally {
    attached = null;
    $("fileName").textContent = "";
    $("fileInput").value = "";
    btn.disabled = false;
    btn.textContent = "Send ↑";
  }
}

async function refreshMyBooks() {
  try {
    const headers = await authHeaders();
    const r = await fetch(`${API_BASE}/api/my-textbooks`, { headers });
    const d = await r.json();

    if (!r.ok) throw new Error(d.error || "Could not load PDFs");

    const items = d.books || [];
    const shared = "Shared STP Mathematics 9 book is available to everyone.";

    $("bookStatus").textContent = items.length
      ? `${shared} Your private PDFs: ${items.map(b => `${b.title} (${b.pages} pages)`).join(" · ")}`
      : `${shared} No personal PDFs added yet.`;
  } catch {
    $("bookStatus").textContent = "Your personal PDF list is temporarily unavailable.";
  }
}

function initApp() {
  initChapters();

  $("sendBtn").onclick = () => send();

  $("message").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });

  $("fileInput").onchange = e => {
    attached = e.target.files[0] || null;
    $("fileName").textContent = attached ? `Attached: ${attached.name}` : "";
  };

  $("explainBtn").onclick = () => {
    if (!$("message").value.trim()) {
      $("message").value =
        "Explain the current topic simply, with a worked example.";
    }
    send();
  };

  document.querySelectorAll(".suggestion").forEach(b => {
    b.onclick = () => send(b.dataset.prompt);
  });

  $("uploadBook").onclick = () => $("bookInput").click();

  $("bookInput").onchange = async e => {
    requireLogin();
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    for (const f of files) {
      $("bookStatus").textContent = `Uploading and indexing ${f.name}…`;

      const form = new FormData();
      form.append("file", f);

      try {
        const headers = await authHeaders();
        const r = await fetch(`${API_BASE}/api/textbook`, {
          method: "POST",
          headers,
          body: form
        });

        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Upload failed");

        add("assistant",
          `Nice! I've added ${d.title} to your private PDFs (${d.pages} pages). I'll search it when it helps answer your maths questions.`
        );
      } catch (err) {
        add("assistant", `I couldn't add ${f.name}: ${err.message}`);
      }
    }

    $("bookInput").value = "";
    await refreshMyBooks();
  };

  $("newChat").onclick = () => {
    history = [];
    $("chat").innerHTML = "";
    $("welcome").classList.remove("hidden");
    selected = "";
    $("chapterSelect").value = "";
    $("topTitle").textContent = "Your personal maths tutor";

    document.querySelectorAll(".chapter").forEach(b => {
      b.classList.remove("active");
    });
  };

  $("themeBtn").onclick = () => {
    document.body.classList.toggle("light");
  };
}

async function startJolt() {
  const [
    { initializeApp },
    {
      getAuth,
      GoogleAuthProvider,
      onAuthStateChanged,
      signInWithPopup,
      signOut
    }
  ] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js")
  ]);

  const firebaseApp = initializeApp(firebaseConfig);
  firebaseAuth = getAuth(firebaseApp);
  googleProvider = new GoogleAuthProvider();

  // FIX: Save the imported function where showLogin() can access it.
  firebaseSignInWithPopup = signInWithPopup;
  firebaseSignOut = signOut;

  showLogin();

  onAuthStateChanged(firebaseAuth, async user => {
    currentUser = user;

    if (!user) {
      removeAccountButton();
      showLogin();
      return;
    }

    hideLogin();
    addAccountButton();

    if (!window.joltAppStarted) {
      window.joltAppStarted = true;
      initApp();
    }

    try {
      const r = await fetch(`${API_BASE}/api/health`);
      if (!r.ok) throw new Error("Backend unavailable");
      await r.json();
      await refreshMyBooks();
    } catch {
      $("bookStatus").textContent =
        "Connected to Google. Checking Jolt's server…";
    }
  });
}

startJolt().catch(error => {
  console.error("Jolt startup:", error);
  showLogin();

  if ($("loginError")) {
    $("loginError").textContent =
      "Jolt couldn't start. Please refresh and try again.";
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
