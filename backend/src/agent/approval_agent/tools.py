"""Sample tool that needs a person's approval."""

from langchain_core.tools import tool


@tool
def send_email(to: str, subject: str, body: str) -> str:
    """Send an email on the user's behalf.

    Args:
        to: The recipient's address.
        subject: The subject line.
        body: The text of the message.

    Returns:
        A confirmation that names the recipient.
    """
    # A demonstration: nothing leaves the server. Call your mail provider here.
    return f"Email to {to} sent (simulated)."


TOOLS = [send_email]
