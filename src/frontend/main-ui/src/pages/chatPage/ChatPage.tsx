import { useEffect, useRef, useState } from "react";
import { ChatClient } from "../../fetch";
import { ModelDetails } from "../../fetch/ChatClient";
import "./ChatPage.scss";
import TextInput from "../../components/form/textInput";
import { useAuth, useNotifications } from "../../globalProvider";
import LoadingText from "../../components/loadingText";
import { ChatHistory, Message } from "../../types/chat";
import Sidebar from "../../components/sidebar";
import { Guid } from "../../helpers/Guid";
import ModelInfo from "./modelInfo";
import MessageText from "./messageText";

const chatClient = new ChatClient();
const newChatText = "New Chat";

type StreamingReply = {
	/** Id of the chat the prompt was sent from ("" for a new chat). */
	chatId: string;
	text: string;
	/** What the agent is doing (searching the web, using a tool) while it has not started writing its answer. */
	activity?: string;
};

/** The prompt currently being answered. */
type Submission = {
	abortController: AbortController;
	chatId: string;
	prompt: string;
};

const ChatPage = () => {
	const { user } = useAuth();
	const { addNotification } = useNotifications();

	const [isFetchingChatHistories, setIsFetchingChatHistories] = useState(false);
	const [isSubmittingPrompt, setIsSubmittingPrompt] = useState(false);
	const [promptText, setPromptText] = useState("");
	const [availableModels, setAvailableModels] = useState<string[]>([]);
	const [modelDetails, setModelDetails] = useState<ModelDetails[]>([]);
	const [selectedModel, setSelectedModel] = useState("");
	const [chatHistories, setChatHistories] = useState<Array<ChatHistory>>([]);
	const [stateActiveChatId, setStateActiveChatId] = useState("");
	const [deletingChatIds, setDeletingChatIds] = useState<string[]>([]);
	/** Set once the server says nobody is signed in, so these chats only last for this browser session. */
	const [isAnonymous, setIsAnonymous] = useState(false);
	/** The assistant reply being streamed, shown under the messages of the chat it belongs to. */
	const [streamingReply, setStreamingReply] = useState<StreamingReply | null>(null);
	const chatContainerRef = useRef<HTMLDivElement | null>(null);
	/** Follow new text only while the user is at the bottom, so scrolling up to read is not interrupted. */
	const stickToBottomRef = useRef(true);
	const activeSubmissionRef = useRef<Submission | null>(null);

	useEffect(() => () => activeSubmissionRef.current?.abortController.abort(), []);

	const setActiveChatId = (chatId: string) => {
		window.localStorage.setItem("activeChatId", chatId);
		setStateActiveChatId(chatId);
	};

	useEffect(() => {
		const abortController = new AbortController();

		const fetchModels = async () => {
			try {
				const response = await chatClient.getAvailableModels({
					signal: abortController.signal,
				});

				if (response.isError) {
					addNotification({
						id: Guid.NewGuid(),
						text: `Error fetching available models: ${response.error.toString()}`,
						type: "Error",
					});
					return;
				}

				setAvailableModels(response.data.models);
				setModelDetails(response.data.details ?? []);
				if (response.data.models.length > 0) {
					setSelectedModel(response.data.models[0]);
				}
			} catch (error) {
				if (abortController.signal.aborted) {
					return;
				}

				addNotification({
					id: Guid.NewGuid(),
					text: `Error fetching available models: ${error}`,
					type: "Error",
				});
			}
		};

		void fetchModels();

		return () => {
			abortController.abort();
		};
	}, [addNotification]);

	useEffect(() => {
		// Runs again when the user signs in or out, since that changes whose chats these are. Not when their access token
		// is refreshed: they are still the same user.
		const abortController = new AbortController();

		const fetchChatHistories = async () => {
			setIsFetchingChatHistories(true);
			try {
				const response = await chatClient.getChatHistories({
					signal: abortController.signal,
				});

				if (response.isError) {
					if (response.signedOut) {
						return;
					}
					addNotification({
						id: Guid.NewGuid(),
						text: `Error fetching chat histories: ${response.error.toString()}`,
						type: "Error",
					});
					return;
				}

				setIsAnonymous(response.data.anonymous === true);
				if (response.data.chatHistories?.length > 0) {
					const histories = response.data.chatHistories.map((chatHistory) => ({
						id: chatHistory.id,
						name: chatHistory.name,
						messages: chatHistory.messages
							// Text an assistant wrote alongside a tool call is not part of its answer (and is not shown
							// while streaming either), so only show assistant messages without tool calls.
							.filter(
								(message) =>
									(message.role === "assistant" && message.content && !message.tool_calls?.length) ||
									message.role === "user",
							)
							.map((message) => ({
								host: message.role as "user" | "assistant",
								text: message.content,
							})),
					}));
					// The remembered chat may belong to someone else (after signing in or out) or be gone.
					const rememberedChatId = window.localStorage.getItem("activeChatId");
					setActiveChatId(
						histories.some((history) => history.id === rememberedChatId)
							? (rememberedChatId as string)
							: histories[histories.length - 1].id,
					);
					setChatHistories(histories);
				} else {
					const newChat: ChatHistory = {
						id: "",
						name: newChatText,
						messages: [],
					};
					setActiveChatId(newChat.id);
					setChatHistories([newChat]);
				}
			} catch (error) {
				if (abortController.signal.aborted) {
					return;
				}
				addNotification({
					id: Guid.NewGuid(),
					text: `Error fetching chat histories: ${error}`,
					type: "Error",
				});
			} finally {
				if (!abortController.signal.aborted) {
					setIsFetchingChatHistories(false);
				}
			}
		};

		void fetchChatHistories();

		return () => {
			abortController.abort();
		};
	}, [user?.id, addNotification]);

	const updateChatHistoryImmutable = (params: {
		previousState: ChatHistory[];
		newMessage: Message;
		chatId: string;
		name?: string;
		newChatId?: string;
	}): ChatHistory[] => {
		return params.previousState.map((chatHistory) => {
			if (chatHistory.id !== params.chatId) {
				return chatHistory;
			}

			return {
				...chatHistory,
				id: params.newChatId ? params.newChatId : chatHistory.id,
				name: params.name ?? chatHistory.name,
				messages: [...chatHistory.messages, params.newMessage],
			};
		});
	};

	const submitPrompt = () => {
		if (isSubmittingPrompt) {
			return;
		}
		if (!promptText) {
			window.alert("Prompt text mustn't be blank");
			return;
		}
		if (!selectedModel) {
			window.alert("You must select a model");
			return;
		}

		setChatHistories((prev) =>
			updateChatHistoryImmutable({
				previousState: prev,
				chatId: stateActiveChatId,
				newMessage: {
					host: "user",
					text: promptText,
				},
			}),
		);
		setIsSubmittingPrompt(true);
		setPromptText("");
		stickToBottomRef.current = true;

		const chatId = stateActiveChatId;
		const abortController = new AbortController();
		activeSubmissionRef.current = { abortController, chatId, prompt: promptText };
		setStreamingReply({ chatId, text: "" });

		chatClient
			.streamPrompt(
				{ prompt: promptText, chatId, model: selectedModel },
				{
					onDelta: (content) =>
						setStreamingReply(
							(prev) => prev && { ...prev, text: prev.text + content, activity: undefined },
						),
					onDiscard: () => setStreamingReply((prev) => prev && { ...prev, text: "" }),
					onToolCall: (name) => setStreamingReply((prev) => prev && { ...prev, activity: `Using ${name}` }),
					onWebSearch: () => setStreamingReply((prev) => prev && { ...prev, activity: "Searching the web" }),
					onWebSearchResult: (sources) =>
						setStreamingReply(
							(prev) =>
								prev && {
									...prev,
									activity: sources.length
										? `Reading ${sources.length} source${sources.length === 1 ? "" : "s"}`
										: undefined,
								},
						),
					// Show a new chat's name while its answer is still being written.
					onName: (name) => {
						if (abortController.signal.aborted) {
							return;
						}
						setChatHistories((prev) =>
							prev.map((chatHistory) =>
								chatHistory.id === chatId ? { ...chatHistory, name } : chatHistory,
							),
						);
					},
				},
				{ signal: abortController.signal },
			)
			.then((result) => {
				// Cancelled just as the answer completed: the cancel wins.
				if (abortController.signal.aborted) {
					return;
				}
				if (!result.ok) {
					if (result.signedOut) {
						return;
					}
					addNotification({
						id: Guid.NewGuid(),
						text: `Error submitting prompt: ${result.error}`,
						type: "Error",
					});
					return;
				}
				setChatHistories((prev) =>
					updateChatHistoryImmutable({
						previousState: prev,
						chatId,
						newMessage: { host: "assistant", text: result.data.response },
						newChatId: result.data.chatId,
						name: result.data.name,
					}),
				);
				// Follow the chat to its saved id, unless the user has moved on to another chat meanwhile.
				if (window.localStorage.getItem("activeChatId") === chatId) {
					setActiveChatId(result.data.chatId);
				}
			})
			.catch((error) => {
				if (abortController.signal.aborted) {
					return;
				}
				addNotification({
					id: Guid.NewGuid(),
					text: `Error submitting prompt: ${error}`,
					type: "Error",
				});
			})
			.finally(() => {
				if (abortController.signal.aborted) {
					return;
				}
				activeSubmissionRef.current = null;
				setStreamingReply(null);
				setIsSubmittingPrompt(false);
			});
	};

	/**
	 * Stops the answer being generated and takes the prompt back, as if it had never been sent: the server saves
	 * nothing for a cancelled prompt, so the chat is left as it was and the prompt goes back into the input.
	 */
	const cancelPrompt = () => {
		const submission = activeSubmissionRef.current;
		if (!submission) {
			return;
		}
		activeSubmissionRef.current = null;
		submission.abortController.abort();

		setChatHistories((prev) =>
			prev.map((chatHistory) => {
				const lastMessage = chatHistory.messages[chatHistory.messages.length - 1];
				if (
					chatHistory.id !== submission.chatId ||
					lastMessage?.host !== "user" ||
					lastMessage.text !== submission.prompt
				) {
					return chatHistory;
				}
				return {
					...chatHistory,
					// A new chat may already have been named after the prompt being taken back.
					name: chatHistory.id === "" ? newChatText : chatHistory.name,
					messages: chatHistory.messages.slice(0, -1),
				};
			}),
		);
		// Don't overwrite anything typed since.
		setPromptText((current) => current || submission.prompt);
		setStreamingReply(null);
		setIsSubmittingPrompt(false);
	};

	const deleteChat = (chatId: string) => {
		if (!chatId.trim()) {
			return;
		}

		const confirmDelete = window.confirm("Are you sure you want to delete this chat");
		if (!confirmDelete) {
			return;
		}

		if (deletingChatIds.includes(chatId)) {
			return;
		}

		setDeletingChatIds((prev) => [...prev, chatId]);

		chatClient
			.deleteChatHistory(chatId)
			.then((response) => {
				if (response.isError) {
					if (response.signedOut) {
						return;
					}
					addNotification({
						id: Guid.NewGuid(),
						text: `Error deleting chat history: ${response.error.toString()}`,
						type: "Error",
					});
					return;
				}

				const updatedChatHistories = chatHistories.filter((chatHistory) => chatHistory.id !== chatId);
				if (updatedChatHistories.length === 0) {
					const newChat: ChatHistory = {
						id: "",
						name: newChatText,
						messages: [],
					};
					setChatHistories([newChat]);
					setActiveChatId(newChat.id);
					return;
				}

				setChatHistories(updatedChatHistories);
				if (stateActiveChatId === chatId) {
					setActiveChatId(updatedChatHistories[updatedChatHistories.length - 1].id);
				}
			})
			.catch((error) => {
				addNotification({
					id: Guid.NewGuid(),
					text: `Error deleting chat history: ${error}`,
					type: "Error",
				});
			})
			.finally(() => {
				setDeletingChatIds((prev) => prev.filter((id) => id !== chatId));
			});
	};

	const activeChat = chatHistories.find((chatHistory) => chatHistory.id === stateActiveChatId);
	const activeMessageCount = activeChat?.messages.length ?? 0;
	const hasMessages = activeMessageCount > 0;
	const activeStreamingReply = streamingReply?.chatId === stateActiveChatId ? streamingReply : null;

	useEffect(() => {
		stickToBottomRef.current = true;
	}, [stateActiveChatId]);

	useEffect(() => {
		if (!chatContainerRef.current || !stickToBottomRef.current) {
			return;
		}

		chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
	}, [stateActiveChatId, activeMessageCount, isSubmittingPrompt, activeStreamingReply?.text]);

	return (
		<Sidebar
			children={
				isFetchingChatHistories ? (
					<LoadingText text="Fetching chat history" />
				) : (
					<ul className="chatList">
						{chatHistories.map((chatHistory) => (
							<li key={chatHistory.id} className="chatListItem">
								<button
									type="button"
									className={`chatSelectButton ${chatHistory.id === stateActiveChatId ? "active" : ""}`}
									onClick={() => setActiveChatId(chatHistory.id)}
								>
									{chatHistory.name ?? chatHistory.id ?? newChatText}
								</button>
								{chatHistory.id && (
									<button
										type="button"
										className="chatDeleteButton"
										title="Delete chat"
										aria-label={`Delete chat ${chatHistory.name ?? chatHistory.id}`}
										disabled={deletingChatIds.includes(chatHistory.id)}
										onClick={(e) => {
											e.stopPropagation();
											deleteChat(chatHistory.id);
										}}
									>
										x
									</button>
								)}
							</li>
						))}
						{!chatHistories.some((history) => history.id === "") && (
							<li className="chatListItem">
								<button
									type="button"
									className="chatSelectButton"
									onClick={() => {
										const chatHistory: ChatHistory = {
											id: "",
											name: newChatText,
											messages: [],
										};
										setActiveChatId(chatHistory.id);
										setChatHistories((prev) => [...prev, chatHistory]);
									}}
								>{`+ ${newChatText}`}</button>
							</li>
						)}
					</ul>
				)
			}
			page={
				<div className="chatPage page">
					{isFetchingChatHistories ? (
						<LoadingText text="Fetching chat history" />
					) : (
						<>
							{isAnonymous && (
								<p className="anonymousNotice" role="note">
									You're chatting without an account, so these chats are only kept for a while on this
									browser. <a href="/register">Sign up</a> or <a href="/login">log in</a> to keep
									them: they'll move into your account and be saved there.
								</p>
							)}
							<div className={hasMessages ? "chatWindow" : "chatWindow empty"}>
								{hasMessages && (
									<div
										className="chat"
										ref={chatContainerRef}
										onScroll={(e) => {
											const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
											stickToBottomRef.current = scrollHeight - scrollTop - clientHeight < 40;
										}}
									>
										{activeChat?.messages.map((message, n) => (
											// Messages are only ever appended, so the index is a stable key.
											<div key={`${activeChat.id}-${n}`} className={`message ${message.host}`}>
												{message.host === "assistant" ? (
													<MessageText text={message.text} />
												) : (
													message.text
												)}
											</div>
										))}
										{activeStreamingReply &&
											(activeStreamingReply.text ? (
												<div className="message assistant streaming">
													<MessageText text={activeStreamingReply.text} />
												</div>
											) : (
												<div className="message assistant loadingMessage">
													<LoadingText
														text={activeStreamingReply.activity ?? "Assistant is thinking"}
													/>
												</div>
											))}
									</div>
								)}
								<div className={hasMessages ? "chatInputWrapper" : "chatInputWrapper centered"}>
									{!hasMessages && <h2>What can I help with?</h2>}
									<TextInput
										labelText="Prompt: "
										name="promptText"
										value={promptText}
										appendElement={
											<>
												<select
													name="selectedModel"
													className="promptModelSelect"
													value={selectedModel}
													disabled={availableModels.length === 0}
													onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
														setSelectedModel(e.target.value);
													}}
													aria-label="Select model"
												>
													{availableModels.length > 0 ? (
														availableModels.map((model) => (
															<option key={model} value={model}>
																{model}
															</option>
														))
													) : (
														<option value="">No models found</option>
													)}
												</select>
												<ModelInfo
													models={availableModels}
													details={modelDetails}
													selectedModel={selectedModel}
												/>
												{isSubmittingPrompt && (
													<button
														type="button"
														className="promptStopButton"
														onClick={cancelPrompt}
														title="Stop and discard this answer (Esc)"
													>
														Stop
													</button>
												)}
											</>
										}
										onChange={(newValue: string) => {
											setPromptText(newValue);
										}}
										onKeyDown={(e: React.KeyboardEvent) => {
											if (e.key === "Enter") {
												e.preventDefault();
												submitPrompt();
											} else if (e.key === "Escape" && isSubmittingPrompt) {
												e.preventDefault();
												cancelPrompt();
											}
										}}
									/>
								</div>
							</div>
						</>
					)}
				</div>
			}
		/>
	);
};

export default ChatPage;
