import { Link } from "react-router-dom";
import { useAuth } from "../../globalProvider";
import "./HomePage.scss";

const features = [
	{
		title: "Choose your model",
		text: "Pick from the open AI models available and switch between them whenever you like, even mid conversation. They run on this app's own server.",
	},
	{
		title: "Answers as they're written",
		text: "Replies appear word by word as they're generated, so you can start reading straight away. Changed your mind? Stop an answer at any time and your question becomes editable again.",
	},
	{
		title: "Tools when it needs them",
		text: "The assistant can search the web, check today's date and time, and generate random numbers, UUIDs and hashes to help answer you.",
	},
	{
		title: "Pick up where you left off",
		text: "Every chat gets a name automatically and sits in the sidebar, so you can jump back into an earlier conversation.",
	},
];

const HomePage = () => {
	const { user } = useAuth();

	return (
		<div className="homePage page">
			<section className="homeHero">
				<h1>Chat with AI, your way</h1>
				<p className="homeIntro">
					Ask questions, talk through ideas or get help with everyday tasks. Pick a model, type a message and
					you're away.
				</p>
				<div className="homeActions">
					<Link className="homeAction primary" to="/chat">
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
				<p className="homeNotice signedIn">
					Welcome back{user.firstName ? `, ${user.firstName}` : ""}. Your chats are saved to your account, so
					they'll be waiting for you whenever you come back.
				</p>
			) : (
				<div className="homeNotice" role="note">
					<p>
						<strong>No account needed to try it.</strong> You can start chatting straight away, but chats
						you have without an account are only kept on this browser for a while. They're cleared when you
						close your browser or after a day without use.
					</p>
					<p>
						Want to keep them? <Link to="/register">Sign up</Link> or <Link to="/login">log in</Link> and
						the chats you've already had here move into your account. From then on everything is saved,
						ready for you on any device whenever you come back.
					</p>
				</div>
			)}

			<section className="homeFeatures" aria-label="What you can do">
				{features.map((feature) => (
					<article key={feature.title} className="homeFeature">
						<h2>{feature.title}</h2>
						<p>{feature.text}</p>
					</article>
				))}
			</section>
		</div>
	);
};

export default HomePage;
