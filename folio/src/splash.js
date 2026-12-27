const splash = document.getElementById("splash");
function guardLaunch(event) {
  if (
    document.body.classList.contains("launching") &&
    !splash.contains(event.target)
  ) {
    event.stopImmediatePropagation();
    if (event.type === "drop") event.preventDefault();
  }
}
for (const type of ["keydown", "drop"])
  window.addEventListener(type, guardLaunch, true);
function launchError() {
  if (!splash.isConnected || splash.classList.contains("failed")) return;
  splash.classList.add("failed");
  const message = splash.querySelector(".launchWait");
  message.textContent = "Folio couldn’t open the library.";
  const retry = document.createElement("button");
  retry.textContent = "Try again";
  retry.onclick = () => location.reload();
  message.append(retry);
}
window.addEventListener("error", launchError);
async function launchFolio(load) {
  try {
    // Use the running CSS animations as the minimum, never a fixed startup delay.
    const entrance = splash
      .querySelector(".signature")
      .getAnimations({ subtree: true });
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    await Promise.all([
      load(),
      document.fonts.ready,
      ...entrance.map((a) => a.finished.catch(() => {})),
    ]);
    if (splash.classList.contains("failed")) return;
    document.body.classList.remove("launching");
    splash.classList.add("depart");
    await Promise.allSettled(splash.getAnimations().map((a) => a.finished));
    splash.remove();
    for (const type of ["keydown", "drop"])
      window.removeEventListener(type, guardLaunch, true);
    window.removeEventListener("error", launchError);
  } catch (error) {
    console.error(error);
    launchError();
  }
}
