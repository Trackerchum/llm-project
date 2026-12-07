import { Link } from "react-router-dom";
import { useAuth } from "../../globalProvider";
import Icon, { IconName } from "../../components/icon";
import { useDocumentTitle } from "../../hooks";
import "./HomePage.scss";

const features: Array<{ icon: IconName; title: string; text: string }> = [
	{
		icon: "layers",
		title: "Choose your model",
		text: "Pick from the open AI models available and switch between them whenever you like, even mid conversation. They run on this app's own server.",
	},
	{
		icon: "zap",
		title: "Answers as they're written",
		text: "Replies appear word by word as they're generated, so you can start reading straight away. Changed your mind? Stop an answer at any time and your question becomes editable again.",
	},
	{
		icon: "globe",
		title: "Tools when it needs them",
		text: "The assistant can search the web, check today's date and time, and generate random numbers, UUIDs and hashes to help answer you.",
	},
	{
		icon: "clock",
		title: "Pick up where you left off",
		text: "Every chat gets a name automatically and sits in the sidebar, so you can jump back into an earlier conversation.",
	},
];

const HomePage = () => {
	useDocumentTitle();
	const { user } = useAuth();

	return (
		<div className="homePage">
			<section className="homeHero">
				<p className="homeHero__eyebrow">
					<Icon name="sparkle" size={1} />
					Open models, run on this app's own server
				</p>
				<h1>Chat with AI, your way</h1>
				<p className="homeHero__intro">
					Ask questions, talk through ideas or get help with everyday tasks. Pick a model, type a message and
					you're away.
				</p>
				<div className="homeHero__actions">
					<Link className="homeAction homeAction--primary" to="/chat">
						Start chatting
					</Link>
					{!user && (
						<Link className="homeAction" to="/register">
							Create an account
						</Link>
					)}
				</div>
			</section>

			{user ? (
				<p className="homeNotice homeNotice--signedIn">
					<Icon name="checkCircle" />
					<span>
						Welcome back{user.firstName ? `, ${user.firstName}` : ""}. Your chats are saved and waiting for
						you.
					</span>
				</p>
			) : (
				<div className="homeNotice" role="note">
					<Icon name="info" />
					<div>
						<p>
							<strong>No account needed to try it.</strong> You can start chatting straight away, but
							chats you have without an account are only kept on this browser for a while. They're cleared
							when you close your browser or after a day without use.
						</p>
						<p>
							Want to keep them? <Link to="/register">Sign up</Link> or <Link to="/login">log in</Link>{" "}
							and the chats you've already had here move into your account. From then on everything is
							saved, ready for you on any device whenever you come back.
						</p>
					</div>
				</div>
			)}

			<section className="homeFeatures" aria-labelledby="homeFeaturesHeading">
				<h2 id="homeFeaturesHeading" className="visually-hidden">
					What you can do
				</h2>
				{features.map((feature) => (
					<article key={feature.title} className="homeFeature">
						<span className="homeFeature__icon" aria-hidden="true">
							<Icon name={feature.icon} />
						</span>
						<h3>{feature.title}</h3>
						<p>{feature.text}</p>
					</article>
				))}
			</section>
		</div>
	);
};

export default HomePage;
