use serde::{Deserialize, Serialize};

/// Supported drawing tools
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ToolType {
    Pen,
    Line,
    Arrow,
    Rectangle,
    Ellipse,
    Text,
    Eraser,
    // Diagram & Design System shapes
    Diamond,
    Database,
    Cloud,
    Sticky,
    Card,
    SpeechBubble,
    Star,
}

/// 2D coordinate point
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// A discrete drawing element (stroke, shape, or text)
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DrawElement {
    pub id: String,
    pub tool: ToolType,
    pub points: Vec<Point>,
    pub color: String,
    pub width: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

/// Inbound messages sent from browser clients
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMessage {
    /// Add or finish a new drawing element
    AddElement { element: DrawElement },
    /// Delete an element by its ID (e.g. via eraser)
    DeleteElement { id: String },
    /// Clear all elements in the room
    ClearRoom,
    /// Real-time live cursor movement
    CursorMove {
        x: f64,
        y: f64,
        name: String,
        color: String,
    },
    /// Bulk import elements (when a user imports a saved file)
    ImportElements { elements: Vec<DrawElement> },
    /// Trigger an ephemeral floating emoji reaction
    EmojiReaction {
        emoji: String,
        x: f64,
        y: f64,
    },
}

/// Outbound messages broadcast to browser clients
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage {
    /// Sent to a newly connected client with initial canvas history
    RoomSync {
        room_id: String,
        your_id: String,
        elements: Vec<DrawElement>,
    },
    /// Broadcast when a peer adds an element
    ElementAdded { element: DrawElement },
    /// Broadcast when a peer deletes an element
    ElementDeleted { id: String },
    /// Broadcast when the room is cleared
    RoomCleared,
    /// Broadcast when a peer moves their cursor
    PeerCursor {
        id: String,
        name: String,
        color: String,
        x: f64,
        y: f64,
    },
    /// Broadcast when a peer disconnects
    PeerDisconnected { id: String },
    /// Broadcast when a file is imported and elements are replaced
    ElementsReplaced { elements: Vec<DrawElement> },
    /// Broadcast when a peer sends an ephemeral floating emoji reaction
    PeerEmojiReaction {
        id: String,
        emoji: String,
        x: f64,
        y: f64,
    },
}
