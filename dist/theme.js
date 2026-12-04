(() => {
  "use strict";
  const media=matchMedia("(prefers-color-scheme: light)");
  const root=document.documentElement;
  let preference;
  try { preference=localStorage.getItem("outlook-theme"); } catch { /* Use system preference. */ }
  const update=()=>{root.dataset.theme=preference==="light"||preference==="dark"?preference:media.matches?"light":"dark";};
  update();
  media.addEventListener("change",update);
  window.OutlookTheme={
    get current(){return root.dataset.theme;},
    toggle(){
      preference=root.dataset.theme==="dark"?"light":"dark";
      try { localStorage.setItem("outlook-theme",preference); } catch { /* Preference lasts for this page. */ }
      update();
    }
  };
})();
