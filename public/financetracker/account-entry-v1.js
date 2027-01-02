"use strict";
const root=document.getElementById("account-root");
MahalAccount.mount({container:root,config:window.MAHAL_ACCOUNT_CONFIG,getLocalState:()=>{const raw=localStorage.getItem(Mahal.KEY);return raw?JSON.parse(raw):Mahal.newState();},validateState:Mahal.validate});
