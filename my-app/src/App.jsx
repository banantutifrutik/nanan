import { useEffect, useRef, useState } from "react";

const WS_BASE = "ws://localhost:8000/ws";

export default function App() {
  // Экран входа
  const [usernameInput, setUsernameInput] = useState("");
  const [joined, setJoined] = useState(false);
  const [username, setUsername] = useState("");

  // Состояние чата
  const [messages, setMessages] = useState([]);   // { type, username?, text, timestamp }
  const [users, setUsers] = useState([]);         // список онлайн-пользователей
  const [text, setText] = useState("");
  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [error, setError] = useState(null);

  const wsRef = useRef(null);
  const listRef = useRef(null);

  // Скролл вниз при новых сообщениях
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  // 4. Подключение WebSocket по имени пользователя
  useEffect(() => {
    if (!joined || !username) return;

    const ws = new WebSocket(`${WS_BASE}/${encodeURIComponent(username)}`);
    wsRef.current = ws;
    setConnectionStatus("connecting");
    setError(null);

    ws.onopen = () => {
      setConnectionStatus("connected");
    };

    // 5. Приём сообщений — все через один обработчик, тип различаем по data.type
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        if (data.type === "error") {
          setError(data.text);
          setConnectionStatus("error");
          return;
        }

        // Обновляем список онлайн-пользователей (если пришёл)
        if (Array.isArray(data.users)) {
          setUsers(data.users);
        }

        // Добавляем сообщение любого типа: system | message
        setMessages((prev) => [
          ...prev,
          {
            type: data.type,          // "system" | "message"
            username: data.username,  // есть только у "message"
            text: data.text,
            timestamp: data.timestamp,
          },
        ]);
      } catch (err) {
        console.error("Не удалось разобрать сообщение:", err);
      }
    };

    ws.onerror = () => {
      setError("Ошибка WebSocket-соединения. Проверьте, что backend запущен.");
      setConnectionStatus("error");
    };

    ws.onclose = (event) => {
      setConnectionStatus("disconnected");
      if (event.code === 4001) {
        // Имя занято — возвращаем на экран входа
        setJoined(false);
        setUsername("");
      }
    };

    // Cleanup: закрываем соединение при размонтировании/смене пользователя
    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [joined, username]);

  // 5. Отправка сообщения
  const handleSend = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError("Соединение не активно");
      return;
    }
    wsRef.current.send(JSON.stringify({ text: trimmed }));
    setText("");
  };

  const handleJoin = (e) => {
    e.preventDefault();
    const name = usernameInput.trim();
    if (!name) {
      setError("Введите имя");
      return;
    }
    setError(null);
    setUsername(name);
    setJoined(true);
    setMessages([]);
    setUsers([]);
  };

  const handleLeave = () => {
    if (wsRef.current) wsRef.current.close();
    setJoined(false);
    setUsername("");
    setUsernameInput("");
    setMessages([]);
    setUsers([]);
    setConnectionStatus("disconnected");
  };

  // ============================================================
  // Экран входа
  // ============================================================
  if (!joined) {
    return (
      <div className="container">
        <h1>Вход в чат</h1>
        <form className="card" onSubmit={handleJoin}>
          <label>
            Ваше имя
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="например, Alice"
              maxLength={32}
              autoFocus
            />
          </label>
          <button type="submit">Войти</button>
        </form>
        {error && <div className="card error">{error}</div>}
      </div>
    );
  }

  // ============================================================
  // Экран чата
  // ============================================================
  return (
    <div className="container">
      <div className="header">
        <h1>Чат — {username}</h1>
        <div className="header-right">
          <span className={`badge ${connectionStatus}`}>
            {connectionStatus === "connected" ? "онлайн" : connectionStatus}
          </span>
          <button className="secondary" onClick={handleLeave}>
            Выйти
          </button>
        </div>
      </div>

      <div className="chat-layout">
        {/* Список сообщений */}
        <div className="card messages" ref={listRef}>
          {messages.length === 0 ? (
            <p className="muted">Сообщений пока нет</p>
          ) : (
            messages.map((m, i) => (
              <div
                key={i}
                className={
                  m.type === "system" ? "msg system" : "msg user"
                }
              >
                {m.type === "system" ? (
                  // 6. Системные сообщения — курсив, без автора
                  <span className="system-text">{m.text}</span>
                ) : (
                  // Обычные сообщения — автор жирным, текст обычный
                  <>
                    <span
                      className={
                        "author " +
                        (m.username === username ? "self" : "")
                      }
                    >
                      {m.username}
                    </span>
                    <span className="text">{m.text}</span>
                  </>
                )}
                <span className="time">
                  {new Date(m.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Онлайн-пользователи */}
        <div className="card users">
          <h3>Онлайн ({users.length})</h3>
          <ul>
            {users.map((u) => (
              <li key={u} className={u === username ? "self" : ""}>
                {u} {u === username && "(вы)"}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 5. Форма отправки */}
      <form className="card send-form" onSubmit={handleSend}>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Введите сообщение..."
          disabled={connectionStatus !== "connected"}
          autoFocus
        />
        <button type="submit" disabled={connectionStatus !== "connected"}>
          Отправить
        </button>
      </form>

      {error && <div className="card error">{error}</div>}
    </div>
  );
}