import { createStore } from "./store.ts";

const KEY = "memo.unlocked";
/**
 * 展示版每次重新打開米莫都先走一次登入（看著我登入或輸入密碼），同一個分頁重新整理則不用。
 * 正式使用時不這樣做：機器半夜重開機後若停在登入畫面，就不會提醒長者吃藥。
 */
export const unlock = createStore({ unlocked: sessionStorage.getItem(KEY) === "1" });
export const setUnlocked = () => {
  sessionStorage.setItem(KEY, "1");
  unlock.set({ unlocked: true });
};
