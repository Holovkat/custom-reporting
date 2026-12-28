document.documentElement.classList.remove('no-js');
document.querySelectorAll('[data-copy]').forEach(function (btn) {
  btn.addEventListener('click', async function () {
    var target=document.getElementById(btn.dataset.copy), out=document.getElementById(btn.dataset.copy+'-status'), text=target.textContent;
    var ok=false;
    try { if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(text);ok=true;} } catch(e){}
    if(!ok){ try {var t=document.createElement('textarea');t.value=text;t.setAttribute('aria-label','Text to copy');t.style.cssText='position:fixed;left:-10000px;top:0';document.body.appendChild(t);t.select();ok=document.execCommand('copy');t.remove();btn.focus();}catch(e){} }
    if(ok){out.textContent='Copied.';return;}
    var sel=window.getSelection(),range=document.createRange();range.selectNodeContents(target);if(sel){sel.removeAllRanges();sel.addRange(range);}out.textContent='Text selected. Use your device’s Copy command.';
  });
});