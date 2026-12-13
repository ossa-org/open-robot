pub mod run {
    use sea_orm::entity::prelude::*;

    #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
    #[sea_orm(table_name = "runs")]
    pub struct Model {
        #[sea_orm(primary_key, auto_increment = false)]
        pub robot_id: String,
        #[sea_orm(primary_key, auto_increment = false)]
        pub mission_id: String,
        pub kind: String,
        pub map_id: Option<String>,
        pub started_at: i64,
        pub room: Option<i32>,
        #[sea_orm(column_type = "Text")]
        pub segments: String,
    }

    #[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
    pub enum Relation {}

    impl ActiveModelBehavior for ActiveModel {}
}

pub mod room {
    use sea_orm::entity::prelude::*;

    #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
    #[sea_orm(table_name = "rooms")]
    pub struct Model {
        #[sea_orm(primary_key, auto_increment = false)]
        pub robot_id: String,
        #[sea_orm(primary_key, auto_increment = false)]
        pub map_id: String,
        #[sea_orm(primary_key, auto_increment = false)]
        pub room_id: String,
        pub name: String,
        pub kind: String,
        pub map_version: Option<String>,
    }

    #[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
    pub enum Relation {}

    impl ActiveModelBehavior for ActiveModel {}
}

pub mod layout {
    use sea_orm::entity::prelude::*;

    #[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
    #[sea_orm(table_name = "layouts")]
    pub struct Model {
        #[sea_orm(primary_key, auto_increment = false)]
        pub robot_id: String,
        #[sea_orm(primary_key, auto_increment = false)]
        pub map_id: String,
        #[sea_orm(column_type = "Text")]
        pub contents: String,
    }

    #[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
    pub enum Relation {}

    impl ActiveModelBehavior for ActiveModel {}
}
