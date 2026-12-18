const { contextBridge, ipcRenderer: ipc } = require("electron");
contextBridge.exposeInMainWorld("sky", {
  on: (name, fn) => {
    if (
      ["ui", "mark", "clear", "chat-chunk", "chat-model", "voice-log"].includes(
        name,
      )
    )
      ipc.on(name, (_, ...args) => fn(...args));
  },
  send: (name, ...args) => {
    if (
      [
        "resize",
        "stop",
        "hide",
        "quit",
        "result",
        "audio",
        "command",
        "warm",
        "openChat",
      ].includes(name)
    )
      ipc.send(name, ...args);
  },
  invoke: (name, ...args) => {
    if (
      [
        "voice",
        "save",
        "settings",
        "checkUpdates",
        "installUpdate",
        "updateState",
        "automaticUpdates",
        "startAtLogin",
        "pointerMode",
        "account",
        "routerModels",
        "gatewayModels",
        "localModels",
        "localSetup",
        "localGuide",
        "permissions",
        "testScreen",
        "getKey",
        "chat",
        "resetAllowedActions",
        "setAgentMode",
        "runDoctor",
        "copyReport",
        "setAutoListen",
        "chatHistory",
        "clearChatHistory",
        "clearMemory",
      ].includes(name)
    )
      return ipc.invoke(name, ...args);
  },
});
