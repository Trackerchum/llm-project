import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChatClient } from "../../fetch";
import { ChatCompression, ModelDetails, SavedChat, SavedMessage } from "../../fetch/ChatClient";
import "./ChatPage.scss";
import { useAuth, useNotifications } from "../../globalProvider";
import LoadingText from "../../components/loadingText";
import { ChatHistory, ContextUsage, Message } from "../../types/chat";
import Sidebar from "../../components/sidebar";
import Button from "../../components/button";
import Icon from "../../components/icon";
import { Guid } from "../../helpers/Guid";
import { useDocumentTitle, useMediaQuery } from "../../hooks";
import { maxImagesPerMessage, PreparedImage, prepareImage } from "../../helpers/prepareImage";
import { isPdf, preparePdf } from "../../helpers/preparePdf";
import Composer, { Attachment } from "./composer";
import CompressionMarker from "./compressionMarker";
import ContextMeter, { ContextWarning } from "./contextMeter";
import MessageImages from "./messageImages";
import MessageText from "./messageText";

const chatClient = new ChatClient();
const newChatText = "New chat";
const sidebarId = "chatHistorySidebar";
/** From here up the chat list sits beside the chat; below it, it's a drawer. Matches the lg breakpoint. */
const wideScreenQuery = "(min-width: 1024px)";
const noticeDismissedKey = "anonymousChatNoticeDismissed";

type StreamingReply = {
	/** Id of the chat the prompt was sent from ("" for a new chat). */
	chatId: string;
	text: string;
	/** What the agent is doing (searching the web, using a tool) while it has not started writing its answer. */
	activity?: string;
};

/**
 * A saved chat's messages as shown. Text an assistant wrote alongside a tool call is not part of its answer (and is
 * not shown while streaming either), so only assistant messages without tool calls are shown, with the user's.
 */
const toChatMessages = (messages: SavedMessage[]): Message[] =>
	messages
		.filter(
			(message) =>
				(message.role === "assistant" && message.content && !message.tool_calls?.length) ||
				message.role === "user",
		)
		.map((message) => ({
			host: message.role as "user" | "assistant",
			text: message.content,
			...(message.imageIds?.length
				? { images: message.imageIds.map((imageId) => ({ kind: "saved" as const, imageId })) }
				: {}),
		}));

/**
 * A saved chat's whole conversation as shown: the messages archived each time it was compressed, each followed by a
 * marker, then the messages since.
 */
const toDisplayedMessages = (chat: SavedChat): Message[] => [
	...(chat.archived ?? []).flatMap((segment): Message[] => [
		...toChatMessages(segment.messages),
		{ host: "compression", summary: segment.summary, compressedAt: segment.compressedAt },
	]),
	...toChatMessages(chat.messages),
];

/** The index of the last message the user sent, or -1. */
const lastUserMessageIndex = (messages: Message[]): number => {
	for (let index = messages.length - 1; index >= 0; index--) {
		if (messages[index].host === "user") {
			return index;
		}
	}
	return -1;
};

/** An image (or a PDF's page) attached to the message being written, ready to send. */
type PendingImage = Attachment & PreparedImage;

/** The prompt currently being answered. */
type Submission = {
	abortController: AbortController;
	chatId: string;
	prompt: string;
	images: PendingImage[];
};

const ChatPage = () => {
	const { user } = useAuth();
	const { addNotification } = useNotifications();

	const [isFetchingChatHistories, setIsFetchingChatHistories] = useState(false);
	const [isSubmittingPrompt, setIsSubmittingPrompt] = useState(false);
	const [promptText, setPromptText] = useState("");
	const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
	/** How many batches of images and PDFs are still being prepared. */
	const [filesBeingAdded, setFilesBeingAdded] = useState(0);
	const [availableModels, setAvailableModels] = useState<string[]>([]);
	const [modelDetails, setModelDetails] = useState<ModelDetails[]>([]);
	const [selectedModel, setSelectedModel] = useState("");
	const [chatHistories, setChatHistories] = useState<Array<ChatHistory>>([]);
	const [stateActiveChatId, setStateActiveChatId] = useState("");
	const [deletingChatIds, setDeletingChatIds] = useState<string[]>([]);
	/** Set once the server says nobody is signed in, so these chats only last for this browser session. */
	const [isAnonymous, setIsAnonymous] = useState(false);
	/** The "chats aren't saved" notice, once closed, stays closed for this browser session. */
	const [isNoticeDismissed, setIsNoticeDismissed] = useState(
		() => window.sessionStorage.getItem(noticeDismissedKey) === "true",
	);
	/** The assistant reply being streamed, shown under the messages of the chat it belongs to. */
	const [streamingReply, setStreamingReply] = useState<StreamingReply | null>(null);
	const chatContainerRef = useRef<HTMLDivElement | null>(null);
	/** Follow new text only while the user is at the bottom, so scrolling up to read is not interrupted. */
	const stickToBottomRef = useRef(true);
	const activeSubmissionRef = useRef<Submission | null>(null);
	const isWideScreen = useMediaQuery(wideScreenQuery);
	const [isSidebarOpen, setIsSidebarOpen] = useState(isWideScreen);
	const sidebarToggleRef = useRef<HTMLButtonElement>(null);

	useDocumentTitle("Chat");

	useEffect(() => () => activeSubmissionRef.current?.abortController.abort(), []);

	// Show the chat list beside the chat on a wide screen, and tuck the drawer away on a narrow one.
	useEffect(() => setIsSidebarOpen(isWideScreen), [isWideScreen]);

	const closeSidebar = () => {
		setIsSidebarOpen(false);
		// Once the chat is no longer inert behind the drawer, give focus back to the button that opened it.
		window.setTimeout(() => sidebarToggleRef.current?.focus());
	};

	const dismissNotice = () => {
		window.sessionStorage.setItem(noticeDismissedKey, "true");
		setIsNoticeDismissed(true);
	};

	/** On a narrow screen the drawer covers the chat, so close it once a chat is picked. */
	const closeDrawer = () => {
		if (!isWideScreen) {
			setIsSidebarOpen(false);
		}
	};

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
				if (response.data.models.length > 1) {
					setSelectedModel(response.data.models[1]);
				} else {
					if (response.data.models.length > 0) {
						setSelectedModel(response.data.models[0]);
					}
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
						messages: toDisplayedMessages(chatHistory),
						...(chatHistory.contextUsage ? { contextUsage: chatHistory.contextUsage } : {}),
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
		/** The chat was compressed before this message: mark where, before the message it answers. */
		compression?: ChatCompression;
		/** How full the context window is after this message. */
		contextUsage?: ContextUsage;
	}): ChatHistory[] => {
		return params.previousState.map((chatHistory) => {
			if (chatHistory.id !== params.chatId) {
				return chatHistory;
			}

			const messages = [...chatHistory.messages];
			if (params.compression) {
				const questionIndex = lastUserMessageIndex(messages);
				messages.splice(questionIndex === -1 ? messages.length : questionIndex, 0, {
					host: "compression",
					...params.compression,
				});
			}
			return {
				...chatHistory,
				id: params.newChatId ? params.newChatId : chatHistory.id,
				name: params.name ?? chatHistory.name,
				messages: [...messages, params.newMessage],
				contextUsage: params.contextUsage ?? chatHistory.contextUsage,
			};
		});
	};

	/**
	 * Prepares picked, pasted or dropped images and PDFs and attaches them to the message being written. Each page of a
	 * PDF becomes an image, and counts towards the images a message may have. Anything that doesn't fit, or can't be
	 * attached, is reported.
	 */
	const addFiles = async (files: File[]) => {
		setFilesBeingAdded((count) => count + 1);
		try {
			let room = maxImagesPerMessage - pendingImages.length;
			const added: PendingImage[] = [];
			const leftOut: string[] = [];
			for (const file of files) {
				const pdf = isPdf(file);
				const name = file.name || (pdf ? "the PDF" : "the image");
				if (room <= 0) {
					leftOut.push(name);
					continue;
				}
				try {
					if (pdf) {
						const { pages, pageCount } = await preparePdf(file, room);
						pages.forEach((page, n) =>
							added.push({
								id: Guid.NewGuid(),
								...page,
								label: `${name}, page ${n + 1}`,
								badge: `PDF p.${n + 1}`,
							}),
						);
						room -= pages.length;
						if (pageCount > pages.length) {
							addNotification({
								id: Guid.NewGuid(),
								text:
									`${name} has ${pageCount} pages, so only the first ${pages.length} ` +
									`${pages.length === 1 ? "was" : "were"} attached. ` +
									`A message can have up to ${maxImagesPerMessage} images or PDF pages.`,
								type: "Warning",
							});
						}
					} else {
						added.push({ id: Guid.NewGuid(), ...(await prepareImage(file)) });
						room -= 1;
					}
				} catch (error) {
					addNotification({
						id: Guid.NewGuid(),
						text: `Couldn't attach ${name}: ${(error as Error)?.message ?? error}`,
						type: "Error",
					});
				}
			}
			if (leftOut.length > 0) {
				addNotification({
					id: Guid.NewGuid(),
					text:
						`A message can have up to ${maxImagesPerMessage} images or PDF pages, so ` +
						`${leftOut.join(", ")} ${leftOut.length === 1 ? "wasn't" : "weren't"} attached.`,
					type: "Warning",
				});
			}
			// Files added meanwhile count towards the limit too.
			setPendingImages((current) => [...current, ...added].slice(0, maxImagesPerMessage));
		} finally {
			setFilesBeingAdded((count) => count - 1);
		}
	};

	const removeImage = (id: string) => setPendingImages((current) => current.filter((image) => image.id !== id));

	const submitPrompt = () => {
		if (isSubmittingPrompt || filesBeingAdded > 0) {
			return;
		}
		if (!promptText.trim() && pendingImages.length === 0) {
			return;
		}
		if (!selectedModel) {
			addNotification({
				id: Guid.NewGuid(),
				text: "Choose a model to send your message to.",
				type: "Warning",
			});
			return;
		}

		const images = pendingImages;
		setChatHistories((prev) =>
			updateChatHistoryImmutable({
				previousState: prev,
				chatId: stateActiveChatId,
				newMessage: {
					host: "user",
					text: promptText,
					...(images.length > 0
						? { images: images.map((image) => ({ kind: "local" as const, url: image.url })) }
						: {}),
				},
			}),
		);
		setIsSubmittingPrompt(true);
		setPromptText("");
		setPendingImages([]);
		stickToBottomRef.current = true;

		const chatId = stateActiveChatId;
		const abortController = new AbortController();
		activeSubmissionRef.current = { abortController, chatId, prompt: promptText, images };
		setStreamingReply({ chatId, text: "" });

		chatClient
			.streamPrompt(
				{
					prompt: promptText,
					chatId,
					model: selectedModel,
					...(images.length > 0 ? { images: images.map((image) => image.data) } : {}),
				},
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
					onContextCompression: (phase) => {
						if (abortController.signal.aborted) {
							return;
						}
						setStreamingReply(
							(prev) =>
								prev && {
									...prev,
									activity:
										phase === "started" ? "Context window full, summarising the chat" : undefined,
								},
						);
						if (phase === "started") {
							addNotification({
								id: Guid.NewGuid(),
								text:
									"This chat has filled the model's context window, so its earlier messages are being " +
									"summarised. The model will go on from the summary, and the messages stay in the chat.",
								type: "Warning",
							});
						} else if (phase === "failed") {
							addNotification({
								id: Guid.NewGuid(),
								text:
									"This chat has filled the model's context window, but it couldn't be summarised. The " +
									"model may not see the start of the chat.",
								type: "Warning",
							});
						}
					},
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
						compression: result.data.compression,
						contextUsage: result.data.contextUsage,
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
		// Don't overwrite anything typed or attached since.
		setPromptText((current) => current || submission.prompt);
		setPendingImages((current) => (current.length > 0 ? current : submission.images));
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
	const activeChatName = activeChat?.name ?? newChatText;
	// Newest first.
	const listedChats = [...chatHistories].reverse();

	/** What the assistant is doing, for screen readers: the streaming text itself is too chatty to announce. */
	const status = !activeStreamingReply
		? ""
		: activeStreamingReply.text
			? "Assistant is replying"
			: (activeStreamingReply.activity ?? "Assistant is thinking");

	useEffect(() => {
		stickToBottomRef.current = true;
	}, [stateActiveChatId]);

	useEffect(() => {
		if (!chatContainerRef.current || !stickToBottomRef.current) {
			return;
		}

		chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
	}, [stateActiveChatId, activeMessageCount, isSubmittingPrompt, activeStreamingReply?.text]);

	const selectChat = (chatId: string) => {
		setActiveChatId(chatId);
		closeDrawer();
	};

	const startNewChat = () => {
		if (!chatHistories.some((history) => history.id === "")) {
			setChatHistories((prev) => [...prev, { id: "", name: newChatText, messages: [] }]);
		}
		selectChat("");
	};

	return (
		<div className="chatLayout">
			<Sidebar
				id={sidebarId}
				title="Chat history"
				isOpen={isSidebarOpen}
				modal={!isWideScreen}
				onClose={closeSidebar}
			>
				<Button variant="secondary" icon="plus" fullWidth onClick={startNewChat} className="chatNewButton">
					New chat
				</Button>
				{isFetchingChatHistories ? (
					<p className="chatList__loading">
						<LoadingText text="Loading chats" />
					</p>
				) : (
					<nav aria-label="Chats">
						<ul className="chatList">
							{listedChats.map((chatHistory) => {
								const name = chatHistory.name ?? chatHistory.id ?? newChatText;
								const isActive = chatHistory.id === stateActiveChatId;
								return (
									<li
										key={chatHistory.id}
										className={isActive ? "chatList__item active" : "chatList__item"}
									>
										<button
											type="button"
											className="chatList__select"
											aria-current={isActive ? "true" : undefined}
											onClick={() => selectChat(chatHistory.id)}
										>
											<Icon name="chat" size={1} />
											<span className="chatList__name">{name}</span>
										</button>
										{chatHistory.id && (
											<button
												type="button"
												className="chatList__delete"
												title="Delete chat"
												aria-label={`Delete chat ${name}`}
												disabled={deletingChatIds.includes(chatHistory.id)}
												onClick={(e) => {
													e.stopPropagation();
													deleteChat(chatHistory.id);
												}}
											>
												<Icon name="trash" size={1} />
											</button>
										)}
									</li>
								);
							})}
						</ul>
					</nav>
				)}
			</Sidebar>

			{/* Behind the open drawer on a narrow screen, so out of reach until it closes. */}
			<div className="chatPanel" inert={!isWideScreen && isSidebarOpen}>
				<div className="chatPanel__toolbar">
					<Button
						ref={sidebarToggleRef}
						variant="ghost"
						icon="panel"
						iconOnly
						aria-label="Chat history"
						aria-expanded={isSidebarOpen}
						aria-controls={sidebarId}
						title={isSidebarOpen ? "Hide chat history" : "Show chat history"}
						onClick={() => setIsSidebarOpen((open) => !open)}
					/>
					<h1 className="chatPanel__title">
						<span className="visually-hidden">Chat: </span>
						{activeChatName}
					</h1>
					{hasMessages && (
						<Button
							variant="ghost"
							icon="plus"
							iconOnly
							aria-label="New chat"
							title="New chat"
							onClick={startNewChat}
							className="chatPanel__newChat"
						/>
					)}
				</div>

				{isFetchingChatHistories ? (
					<div className="chatPanel__loading">
						<LoadingText text="Loading your chats" />
					</div>
				) : (
					<div className={hasMessages ? "chatPanel__body" : "chatPanel__body chatPanel__body--empty"}>
						{hasMessages ? (
							<div
								className="chatMessages"
								ref={chatContainerRef}
								role="region"
								aria-label="Conversation"
								// Scrollable, so it must be reachable to scroll with the keyboard.
								tabIndex={0}
								onScroll={(e) => {
									const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
									stickToBottomRef.current = scrollHeight - scrollTop - clientHeight < 40;
								}}
							>
								<div className="chatMessages__inner">
									{activeChat?.messages.map((message, n) =>
										message.host === "compression" ? (
											<CompressionMarker
												key={`${activeChat.id}-compressed-${message.compressedAt}`}
												summary={message.summary}
												compressedAt={message.compressedAt}
											/>
										) : (
											// Messages are only appended (a marker goes in before the last one, which then
											// re-renders), so the index is a stable key.
											<div
												key={`${activeChat.id}-${n}`}
												className={`message message--${message.host}`}
											>
												<span className="visually-hidden">
													{message.host === "user" ? "You said: " : "Assistant said: "}
												</span>
												{message.images && message.images.length > 0 && (
													<MessageImages chatId={activeChat.id} images={message.images} />
												)}
												{message.host === "assistant" ? (
													<MessageText text={message.text} />
												) : (
													message.text
												)}
											</div>
										),
									)}
									{activeStreamingReply &&
										(activeStreamingReply.text ? (
											<div className="message message--assistant message--streaming">
												<MessageText text={activeStreamingReply.text} />
											</div>
										) : (
											<div className="message message--assistant message--pending">
												<LoadingText text={activeStreamingReply.activity ?? "Thinking"} />
											</div>
										))}
								</div>
							</div>
						) : (
							<div className="chatEmpty">
								<span className="chatEmpty__icon" aria-hidden="true">
									<Icon name="sparkle" size={1.5} />
								</span>
								<h2>What can I help with?</h2>
								<p>Ask a question, talk through an idea or get help with a task.</p>
							</div>
						)}

						<div className="chatPanel__composer">
							{isAnonymous && !isNoticeDismissed && (
								<div className="chatPanel__notice" role="note">
									<Icon name="info" size={1} />
									<p>
										Chats are only kept for a while without an account.{" "}
										<Link to="/register">Sign up</Link> or <Link to="/login">log in</Link> to save
										them.
									</p>
									<button
										type="button"
										className="chatPanel__noticeDismiss"
										aria-label="Dismiss notice"
										onClick={dismissNotice}
									>
										<Icon name="close" size={1} />
									</button>
								</div>
							)}
							<ContextWarning
								key={activeChat?.id}
								usage={activeChat?.contextUsage}
								onStartNewChat={startNewChat}
							/>
							<Composer
								value={promptText}
								onChange={setPromptText}
								onSubmit={submitPrompt}
								onCancel={cancelPrompt}
								isBusy={isSubmittingPrompt}
								models={availableModels}
								modelDetails={modelDetails}
								selectedModel={selectedModel}
								onModelChange={setSelectedModel}
								attachments={pendingImages}
								onAddFiles={(files) => void addFiles(files)}
								onRemoveAttachment={removeImage}
								isAddingFiles={filesBeingAdded > 0}
							/>
							<div className="chatPanel__footer">
								<p className="chatPanel__disclaimer">AI can make mistakes. Check anything important.</p>
								{activeChat?.contextUsage && (
									<ContextMeter usage={activeChat.contextUsage} selectedModel={selectedModel} />
								)}
							</div>
						</div>
					</div>
				)}

				<p className="visually-hidden" role="status">
					{status}
				</p>
			</div>
		</div>
	);
};

export default ChatPage;
